"""One scheduled or manually started pass through all ready Gugum photos."""

from contextlib import closing
import os
import sys
import time

import boto3
from botocore.config import Config
import psycopg

from duplicates import deduplicate_new
from grouping import GROUPING_ALGORITHM_VERSION, group_observations, reconcile_animals
from queue_store import discover, eligible, expire_vectors, pending, publish
from recognition import Encoder, MAX_BYTES


def storage():
    return boto3.client(
        "s3",
        region_name="us-east-1",
        endpoint_url=os.environ["SILO_ENDPOINT"],
        aws_access_key_id=os.environ["SILO_ACCESS_KEY"],
        aws_secret_access_key=os.environ["SILO_SECRET_KEY"],
        config=Config(
            s3={"addressing_style": "path"},
            connect_timeout=4,
            read_timeout=12,
            retries={"total_max_attempts": 2},
        ),
    )


def read_preview(client, key):
    if not key or not key.endswith(".preview-1280.webp"):
        raise ValueError("Expected a medium preview")
    response = client.get_object(Bucket=os.environ["SILO_BUCKET"], Key=key)
    with closing(response["Body"]) as body:
        if response["ContentLength"] > MAX_BYTES:
            raise ValueError("Oversize preview")
        return body.read(MAX_BYTES + 1)


def run(db, cutoff, batch, threads, remaining, suggestions, scan_remaining=None):
    # Session lock auto-releases on disconnect. Each write is separately fenced
    # by the collection generation, source revision and current queue state.
    if not db.execute("select pg_try_advisory_lock(724927102189)").fetchone()[0]:
        print("Photo scan skipped because another worker is active")
        return 0
    discover(db, cutoff)
    expire_vectors(db)
    # Upgrade existing collections and resume interrupted incremental work
    # before a large import can exhaust the time budget.
    reconcile_animals(db, batch, remaining)
    # Resume interrupted grouping even if another import is already queued.
    if db.execute("""select 1 from face_observations
            where person_id is null and not review_pending limit 1""").fetchone():
        group_observations(db, batch, remaining, suggestions)
    scanning = scan_remaining or remaining
    encoder = client = None
    scanned = failures = 0
    while scanning():
        jobs = pending(db, cutoff, batch, GROUPING_ALGORITHM_VERSION)
        if not jobs:
            break
        for job in jobs:
            if not scanning():
                break
            if encoder is None:
                encoder = Encoder(threads)
                client = storage()
            if not eligible(db, job):
                continue
            try:
                data = read_preview(client, job[4])
                if not eligible(db, job):
                    continue
                results = deduplicate_new(encoder.encode(data))
            except Exception:
                # S3 exceptions may contain keys, URLs or other private data.
                results = None
                failures += 1
            publish(db, job, results)
            scanned += 1
    # One batch plan across all completed photos, independent of scan order.
    group_observations(db, batch, remaining, suggestions)
    # Newly numbered animals are pending even when an earlier scan published
    # its detections but stopped before assigning them.
    reconcile_animals(db, batch, remaining)
    print(f"Processed {scanned} photos, {failures} errors")
    return int(failures > 0)


def main():
    end = time.monotonic() + 3300
    batch = int(os.getenv("FACE_SCAN_BATCH_SIZE", "100"))
    threads = int(os.getenv("FACE_SCAN_THREADS", "1"))
    if not 1 <= batch <= 500 or not 1 <= threads <= 2:
        raise ValueError("Invalid limits")
    with psycopg.connect(
        os.environ["POSTGRES_URL"],
        user=os.environ["POSTGRES_USERNAME"],
        password=os.environ["POSTGRES_PASSWORD"],
        connect_timeout=10,
        options="-c statement_timeout=30000 -c lock_timeout=5000",
        autocommit=True,
    ) as db:
        return run(
            db,
            db.execute("select now()").fetchone()[0],
            batch,
            threads,
            lambda: time.monotonic() < end,
            os.getenv("FACE_SUGGESTIONS_ENABLED", "true") == "true",
            scan_remaining=lambda: time.monotonic() < end - 300,
        )


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        print(f"Photo scan stopped ({type(error).__name__})", file=sys.stderr)
        sys.exit(1)
