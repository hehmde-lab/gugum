"""One offline nightly pass through selected private Gugum photos."""

import base64
from contextlib import closing
from datetime import datetime, timezone
import os
import sys
import time

import boto3
from botocore.config import Config
import psycopg

from queue_store import eligible, expire_vectors, pending, publish, rematch
from recognition import Encoder, MAX_BYTES, Vault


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


def run(db, vault, cutoff, batch, threads, remaining, suggestions):
    # Session lock auto-releases on disconnect. Each write is separately fenced
    # by the collection generation, source revision and current queue state.
    if not db.execute("select pg_try_advisory_lock(724927102189)").fetchone()[0]:
        return 0
    expire_vectors(db)
    encoder = client = None
    scanned = failures = 0
    while remaining():
        jobs = pending(db, cutoff, batch)
        if not jobs:
            break
        for job in jobs:
            if not remaining():
                break
            if encoder is None:
                encoder = Encoder(threads)
                client = storage()
            if not eligible(db, job):
                continue
            try:
                if job[5] != "READY":
                    raise ValueError("Preview unavailable")
                data = read_preview(client, job[4])
                if not eligible(db, job):
                    continue
                results = encoder.encode(data)
            except Exception:
                # S3 exceptions may contain keys, URLs or other private data.
                results = None
                failures += 1
            publish(db, job, results, vault)
            scanned += 1
    if suggestions:
        rematch(db, batch, vault, remaining)
    print(f"Processed {scanned} photos, {failures} errors")
    return int(failures > 0)


def main():
    end = time.monotonic() + 3300
    cutoff = datetime.now(timezone.utc).replace(
        hour=3, minute=0, second=0, microsecond=0
    )
    batch = int(os.getenv("FACE_SCAN_BATCH_SIZE", "100"))
    threads = int(os.getenv("FACE_SCAN_THREADS", "1"))
    if not 1 <= batch <= 500 or not 1 <= threads <= 2:
        raise ValueError("Invalid limits")
    vault = Vault(base64.b64decode(os.environ["FACE_EMBEDDING_KEY"], validate=True))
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
            vault,
            cutoff,
            batch,
            threads,
            lambda: time.monotonic() < end,
            os.getenv("FACE_SUGGESTIONS_ENABLED") == "true",
        )


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        print(f"Photo scan stopped ({type(error).__name__})", file=sys.stderr)
        sys.exit(1)
