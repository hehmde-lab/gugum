"""PostgreSQL queue shared with the Gugum backend. Connections use autocommit."""

from collections import defaultdict
from uuid import uuid4

from recognition import MODEL, identify
from subjects import APPEARANCE, DETECTOR

# A collection lock serializes publication with review, revocation and trash.
# Never hold it during Silo reads, inference or vector comparisons.
ACTIVE = """
    from face_scans s
    join memory_assets a on a.id=s.asset_id and a.face_revision=s.revision
    join memories m on m.id=a.memory_id and m.collection_id=s.collection_id
    join memory_collections c on c.id=s.collection_id
    where s.expanded_consent and c.face_enabled and not c.is_global and m.deleted_at is null
      and a.status='READY' and lower(a.content_type) like 'image/%%'
"""
OBSERVATIONS = """
    from face_observations f
    join face_scans s on s.asset_id=f.asset_id and s.collection_id=f.collection_id
    join memory_assets a on a.id=f.asset_id and a.face_revision=s.revision
    join memories m on m.id=a.memory_id and m.collection_id=f.collection_id
    join memory_collections c on c.id=f.collection_id
    where s.expanded_consent and c.face_enabled and not c.is_global and m.deleted_at is null
      and a.status='READY' and s.status='DONE'
      and ((f.model=%s and f.embedding is not null) or f.appearance_model=%s)
"""


def expire_vectors(db):
    # Face-only selections predate category browsing. Preserve their original
    # retention policy, including removal of the unconfirmed observation.
    db.execute("""
        delete from face_observations f using face_scans s
        where s.asset_id=f.asset_id and not s.expanded_consent
          and f.person_id is null and f.created_at < now() - interval '30 days'
    """)
    # Retain the detection for category browsing. An expired vector must not
    # turn into a permanent reference if the owner names this subject later.
    db.execute("""
        with expired as (
            update face_observations set embedding=null, appearance_embedding=null,
                appearance_model=null,suggested_person_id=null,revision=revision+1
            where person_id is null and created_at < now() - interval '30 days'
              and (embedding is not null or appearance_embedding is not null)
            returning id
        ), cleared as (
            delete from face_candidates where face_id in (select id from expired)
        ) delete from face_rejections where face_id in (select id from expired)
    """)


def pending(db, cutoff, batch):
    return db.execute(
        """select c.id, c.face_generation, s.asset_id, s.revision,
                  a.preview_medium_object_key, a.preview_status """
        + ACTIVE
        + """ and s.status='QUEUED' and s.queued_at < %s
          and (s.last_attempt_at is null or s.last_attempt_at < %s)
          and a.preview_status in ('READY','FAILED')
          order by s.queued_at,s.asset_id limit %s""",
        (cutoff, cutoff, batch),
    ).fetchall()


def lock_collection(db, collection):
    return db.execute(
        """select face_generation, face_revision from memory_collections
           where id=%s and face_enabled and not is_global for update""",
        (collection,),
    ).fetchone()


def eligible(db, job, *, lock=False):
    collection, generation, asset, revision, key, preview = job
    source = db.execute(
        "select a.preview_medium_object_key, a.preview_status "
        + ACTIVE
        + """ and s.asset_id=%s and s.collection_id=%s and s.revision=%s
              and c.face_generation=%s and s.status='QUEUED'"""
        + (" for update of s" if lock else ""),
        (asset, collection, revision, generation),
    ).fetchone()
    return source == (key, preview)


def publish(db, job, results, vault):
    collection, generation, asset = job[:3]
    with db.transaction():
        current = lock_collection(db, collection)
        if not current or current[0] != generation:
            return
        if not eligible(db, job, lock=True):
            return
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
            face = str(uuid4())
            encrypted = appearance = None
            if subject.face is not None:
                encrypted = vault.seal(collection, asset, face, subject.face)
            if subject.appearance is not None:
                appearance = vault.seal(
                    collection,
                    asset,
                    face,
                    subject.appearance,
                    APPEARANCE + ":" + subject.category,
                )
            db.execute(
                """insert into face_observations
                   (collection_id,id,asset_id,x,y,w,h,model,embedding,category,appearance_model,appearance_embedding)
                   values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                (
                    collection,
                    face,
                    asset,
                    *subject.box,
                    MODEL if encrypted else DETECTOR,
                    encrypted,
                    subject.category,
                    APPEARANCE if appearance else None,
                    appearance,
                ),
            )


def vectors(
    vault, collection, asset, face, category, model, data, appearance_model, appearance
):
    facial = visual = None
    if model == MODEL and data is not None:
        facial = vault.open(collection, asset, face, data)
    if appearance_model == APPEARANCE and appearance is not None:
        visual = vault.open(
            collection, asset, face, appearance, APPEARANCE + ":" + category
        )
    return facial, visual


def reference_vectors(db, collection, vault):
    rows = db.execute(
        """select person_id,asset_id,id,category,model,embedding,appearance_model,appearance_embedding from (
             select f.person_id,f.asset_id,f.id,f.category,f.model,f.embedding,f.appearance_model,f.appearance_embedding,row_number() over
                (partition by f.person_id order by f.created_at desc,f.id) as rank """
        + OBSERVATIONS
        + """ and f.collection_id=%s and f.person_id is not null
            ) refs where rank<=5""",
        (MODEL, APPEARANCE, collection),
    )
    grouped = defaultdict(list)
    for person, asset, face, category, *data in rows:
        pair = vectors(vault, collection, asset, face, category, *data)
        grouped[category].append((asset, person, *pair))
    return grouped


def rematch(db, batch, vault, remaining):
    # Freeze the set of collection revisions. Concurrent edits wait for tomorrow.
    collections = db.execute(
        "select distinct c.id,c.face_generation,c.face_revision "
        + OBSERVATIONS
        + """ and f.person_id is null and f.matched_revision<>c.face_revision
              order by c.id""",
        (MODEL, APPEARANCE),
    ).fetchall()
    for collection, generation, revision in collections:
        if not remaining():
            break
        references = reference_vectors(db, collection, vault)
        while remaining():
            rows = db.execute(
                """select f.asset_id,f.id,f.revision,f.category,f.model,f.embedding,
                          f.appearance_model,f.appearance_embedding,
                          array(select person_id from face_rejections where face_id=f.id) """
                + OBSERVATIONS
                + """ and f.collection_id=%s and f.person_id is null
                      and f.matched_revision<>%s order by f.id limit %s""",
                (MODEL, APPEARANCE, collection, revision, batch),
            ).fetchall()
            if not rows:
                break
            decisions = []
            for asset, face, version, category, *data, rejected in rows:
                facial, visual = vectors(
                    vault, collection, asset, face, category, *data
                )
                examples = [
                    (p, f, a)
                    for source, p, f, a in references[category]
                    if source != asset
                ]
                proposed = identify(facial, visual, examples, rejected)
                decisions.append((face, version, category, proposed))
            with db.transaction():
                if lock_collection(db, collection) != (generation, revision):
                    break
                with db.cursor() as cursor:
                    for face, version, category, match in decisions:
                        save_match(
                            cursor, collection, revision, face, version, category, match
                        )


def save_match(cursor, collection, revision, face, version, category, match):
    """Replace a version's entire candidate set while the collection is locked."""
    current = cursor.execute(
        """update face_observations
           set suggested_person_id=%s, matched_revision=%s,revision=revision+1
           where collection_id=%s and id=%s and revision=%s and person_id is null
           returning revision""",
        (match.suggestion, revision, collection, face, version),
    ).fetchone()
    if current is None:
        return
    cursor.execute("delete from face_candidates where face_id=%s", (face,))
    if match.candidates:
        cursor.executemany(
            """insert into face_candidates
               (collection_id,face_id,person_id,category,position_index,level,observation_revision)
               values (%s,%s,%s,%s,%s,%s,%s)""",
            [
                (collection, face, person, category, position, match.level, current[0])
                for position, person in enumerate(match.candidates, 1)
            ],
        )
