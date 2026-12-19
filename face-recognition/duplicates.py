"""Suppress redundant animal boxes within one image, independently of identity matching."""

from itertools import combinations, groupby

from queue_store import ACTIVE_IMAGE, SOURCES, lock_collection, vectors
from subjects import Observation


def same_crop(a, b):
    if a.category != b.category or a.category == "person":
        return False
    if a.appearance is None or b.appearance is None:
        return False
    x, y, w, h = a.box
    u, v, s, t = b.box
    width = max(0, min(x + w, u + s) - max(x, u))
    height = max(0, min(y + h, v + t) - max(y, v))
    overlap = width * height
    small, large = sorted((w * h, s * t))
    iou = overlap / (small + large - overlap)
    # NanoDet already suppresses high IoU. A part and a whole animal can
    # have lower IoU even when most of the smaller box is inside the other.
    nested = small <= 0.65 * large and overlap >= 0.75 * small and iou >= 0.30
    return (iou >= 0.75 or nested) and a.appearance @ b.appearance >= 0.85


def redundant(observations):
    neighbors = [{i} for i in range(len(observations))]
    for i, j in combinations(range(len(observations)), 2):
        if same_crop(observations[i], observations[j]):
            neighbors[i].add(j)
            neighbors[j].add(i)
    for i, cluster in enumerate(neighbors):
        # Never hide two separate animals behind a third, larger detection.
        if (
            len(cluster) < 2
            or i != min(cluster)
            or any(neighbors[j] != cluster for j in cluster)
        ):
            continue

        def priority(j):
            x, y, w, h = observations[j].box
            return (-w * h, x, y, w, h, j)

        yield from cluster - {min(cluster, key=priority)}


def deduplicate_new(observations):
    duplicates = set(redundant(observations))
    return [obs for i, obs in enumerate(observations) if i not in duplicates]


# Protect the entire same-species set if any member was reviewed, belongs
# to a multi-photo group, or is referenced by another decision.
CROPS = (
    """select f.asset_id,f.category,f.id,f.person_id,f.x,f.y,f.w,f.h,
              f.appearance_model,f.appearance_embedding,
              ((f.person_id is null and f.revision=0) or
               (p.placeholder and f.revision>0 and f.matched_revision=-f.revision
                and not exists (select 1 from face_observations r
                                where r.person_id=p.id and r.id<>f.id)))
              and f.suggested_person_id is null
              and not exists (select 1 from face_observations r where r.suggested_person_id=p.id)
              and not exists (select 1 from face_candidates r where r.face_id=f.id or r.person_id=p.id)
              and not exists (select 1 from face_rejections r where r.face_id=f.id or r.person_id=p.id)
              and not exists (select 1 from animal_group_rejections r where p.id in (r.person_id,r.target_id))
              and not exists (select 1 from animal_group_suggestions r where p.id in (r.person_id,r.target_id))
    """
    + SOURCES
    + """ join face_observations f on f.asset_id=s.asset_id and f.collection_id=s.collection_id
          left join face_people p on p.id=f.person_id """
    + ACTIVE_IMAGE
    + """ and s.status='DONE' and s.collection_id=%s and f.category<>'person'
          and exists (select 1 from face_observations r where r.asset_id=f.asset_id
                      and r.category=f.category and r.id<>f.id)
          order by f.asset_id,f.category,f.id"""
)


def remove_duplicates(db, collection, ids):
    db.execute(
        """with removed as (
             delete from face_observations where collection_id=%s and id=any(%s)
             returning person_id
           )
           delete from face_people where collection_id=%s and placeholder
           and id in (select person_id from removed)""",
        (collection, ids, collection),
    )
    db.execute(
        "update memory_collections set face_revision=face_revision+1 where id=%s",
        (collection,),
    )


def deduplicate(db, collection, batch, remaining):
    """Repair only automatic tags. Committed removals need no replay on resume."""
    if not remaining():
        return False
    generation, revision = db.execute(
        "select face_generation,face_revision from memory_collections where id=%s",
        (collection,),
    ).fetchone()
    with db.cursor(name="duplicate_animals", withhold=True) as cursor:
        cursor.itersize = batch
        cursor.execute(CROPS, (collection,))
        for _, records in groupby(cursor, key=lambda row: row[:2]):
            if not remaining():
                return False
            rows = list(records)
            if not all(row[-1] for row in rows):
                continue
            observations = [
                Observation(
                    row[4:8], row[1], appearance=vectors(None, None, row[8], row[9])[1]
                )
                for row in rows
            ]
            ids = [rows[i][2] for i in redundant(observations)]
            if ids:
                with db.transaction():
                    if lock_collection(db, collection) != (generation, revision):
                        return False
                    remove_duplicates(db, collection, ids)
                    revision += 1
    return True
