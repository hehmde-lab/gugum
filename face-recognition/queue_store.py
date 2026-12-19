"""PostgreSQL queue shared with the Gugum backend. Connections use autocommit."""

from datetime import timedelta, timezone
from uuid import uuid4

import numpy as np

from recognition import MODEL
from subjects import APPEARANCE, DETECTOR

# Model IDs also distinguish the storage format. Earlier workers wrote
# encrypted bytes under the unsuffixed IDs and must skip our new rows too.
FACE_FORMAT = MODEL + "+f32le"
APPEARANCE_FORMAT = APPEARANCE + "+f32le"

# A collection lock serializes publication with review, revocation and trash.
# Never hold it during Silo reads, inference or vector comparisons.
SOURCES = """
    from face_scans s
    join memory_assets a on a.id=s.asset_id and a.face_revision=s.revision
    join memories m on m.id=a.memory_id and m.collection_id=s.collection_id
    join memory_collections c on c.id=s.collection_id
"""
ACTIVE_IMAGE = """
    where m.deleted_at is null
      and a.status='READY' and lower(a.content_type) like 'image/%%'
"""
ACTIVE = SOURCES + ACTIVE_IMAGE


def discover(db, cutoff):
    """Take one snapshot per pass. Completed photos, including empty ones, stay done."""
    db.execute(
        """
        insert into face_scans (collection_id,asset_id,revision,status,queued_at)
        select m.collection_id,a.id,a.face_revision,'QUEUED',%s
        from memory_assets a join memories m on m.id=a.memory_id
        left join face_scans s on s.asset_id=a.id
        where m.deleted_at is null and a.status='READY' and lower(a.content_type) like 'image/%%'
          and a.preview_status='READY'
          and (s.asset_id is null or s.status='EXCLUDED'
               or (s.status in ('QUEUED','FAILED') and s.revision<a.face_revision))
        on conflict (asset_id) do update set status='QUEUED',revision=excluded.revision,
            queued_at=excluded.queued_at,attempts=0,last_attempt_at=null
        where (face_scans.status='EXCLUDED' and face_scans.revision<=excluded.revision)
           or (face_scans.status in ('QUEUED','FAILED') and face_scans.revision<excluded.revision)
        """,
        (cutoff,),
    )


EXPIRED = """
    (f.person_id is null or exists (
        select 1 from face_people p where p.id=f.person_id and p.placeholder))
    and f.created_at < now() - interval '30 days'
    and (f.embedding is not null or f.appearance_embedding is not null)
"""


def expire_vectors(db):
    # Serialize the loss of evidence with decisions based on that evidence.
    collections = db.execute(
        "select distinct f.collection_id from face_observations f where " + EXPIRED
    ).fetchall()
    for (collection,) in collections:
        with db.transaction():
            if lock_collection(db, collection):
                expire_collection(db, collection)


def expire_collection(db, collection):
    db.execute(
        """
        with expired as (
            update face_observations f set embedding=null, appearance_embedding=null,
                appearance_model=null,suggested_person_id=null,revision=revision+1,
                matched_revision=case when revision>0 and matched_revision=-revision
                                      then -(revision+1) else matched_revision end
            where f.collection_id=%s and """
        + EXPIRED
        + """
            returning id,person_id
        ), cleared as (
            delete from face_candidates where face_id in (select id from expired)
                or person_id in (select person_id from expired)
        ), forgotten as (
            delete from face_rejections where face_id in (select id from expired)
        ), invalidated as (
            delete from animal_group_suggestions where collection_id=%s and
                (person_id in (select person_id from expired)
                or target_id in (select person_id from expired))
            returning collection_id
        )
        update memory_collections set face_revision=face_revision+1
        where id=%s and exists(select 1 from expired)
    """,
        (collection, collection, collection),
    )


def pending(db, started_at, batch, grouping_version=None):
    # Manual runs pick up new photos without spending another retry
    # before the next scheduled pass. Both limits stay fixed across batches.
    retry_before = started_at.astimezone(timezone.utc).replace(
        hour=3, minute=0, second=0, microsecond=0
    )
    if retry_before > started_at:
        retry_before -= timedelta(days=1)
    return db.execute(
        """select c.id, c.face_generation, s.asset_id, s.revision,
                  a.preview_medium_object_key, a.preview_status, s.needs_expansion """
        + ACTIVE
        + """ and (s.status in ('QUEUED','FAILED') or s.needs_expansion) and s.queued_at <= %s
          and (s.last_attempt_at is null or s.last_attempt_at < %s)
          and a.preview_status='READY' and c.grouping_version=coalesce(%s,c.grouping_version)
          order by s.last_attempt_at nulls first,s.queued_at,s.asset_id limit %s""",
        (started_at, retry_before, grouping_version, batch),
    ).fetchall()


def lock_collection(db, collection):
    return db.execute(
        """select face_generation, face_revision from memory_collections
           where id=%s for update""",
        (collection,),
    ).fetchone()


def eligible(db, job, *, lock=False):
    collection, generation, asset, revision, key, preview, expand = job
    source = db.execute(
        "select a.preview_medium_object_key, a.preview_status, s.needs_expansion "
        + ACTIVE
        + """ and s.asset_id=%s and s.collection_id=%s and s.revision=%s
              and c.face_generation=%s and (s.status in ('QUEUED','FAILED') or s.needs_expansion)"""
        + (" for update of s" if lock else ""),
        (asset, collection, revision, generation),
    ).fetchone()
    return source == (key, preview, expand)


def publish(db, job, results):
    collection, generation, asset = job[:3]
    with db.transaction():
        current = lock_collection(db, collection)
        if not current or current[0] != generation:
            return
        if not eligible(db, job, lock=True):
            return
        if job[6]:
            # YuNet already ran. Preserve confirmed and dismissed faces, even if
            # analysis fails. Only the previously missing subject types are new.
            db.execute(
                "update face_scans set needs_expansion=%s,last_attempt_at=now() where asset_id=%s",
                (results is None, asset),
            )
            if results:
                results = [subject for subject in results if subject.face is None]
        else:
            db.execute(
                """update face_scans set attempts=attempts+1,last_attempt_at=now(),
                   status=case when %s then 'DONE' when attempts>=2 then 'FAILED'
                               else 'QUEUED' end where asset_id=%s""",
                (results is not None, asset),
            )
        if results:
            db.execute(
                "update memory_collections set face_revision=face_revision+1 where id=%s",
                (collection,),
            )
        for subject in results or []:
            db.execute(
                """insert into face_observations
                   (collection_id,id,asset_id,x,y,w,h,model,embedding,category,appearance_model,appearance_embedding,fallback_face)
                   values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                (
                    collection,
                    str(uuid4()),
                    asset,
                    *subject.box,
                    FACE_FORMAT if subject.face is not None else DETECTOR,
                    encode_vector(subject.face),
                    subject.category,
                    APPEARANCE_FORMAT if subject.appearance is not None else None,
                    encode_vector(subject.appearance),
                    subject.fallback,
                ),
            )


def encode_vector(vector):
    return None if vector is None else vector.astype("<f4", copy=False).tobytes()


def decode_vector(data, dimensions):
    if data is None or len(data) != dimensions * 4:
        return None
    vector = np.frombuffer(data, dtype="<f4")
    if not np.isfinite(vector).all() or not np.isclose(np.linalg.norm(vector), 1.0):
        return None
    return vector


def vectors(model, data, appearance_model, appearance):
    return (
        decode_vector(data, 128) if model == FACE_FORMAT else None,
        decode_vector(appearance, 384)
        if appearance_model == APPEARANCE_FORMAT
        else None,
    )
