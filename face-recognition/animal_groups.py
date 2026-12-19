"""Reconcile near-duplicate anonymous animal groups without re-reading photos."""

from collections import defaultdict
from itertools import groupby

import numpy as np

from animal_matches import AUTO, MAX_MEMBERS, REVIEW, plan_matches
from queue_store import ACTIVE, APPEARANCE_FORMAT, decode_vector

WINDOW = 8192
VECTOR_LIMIT = 24576
HISTORY = 4096

# Only consider complete, active groups. In particular, never transfer a group
# with a missing vector, a manual decision or an ambiguous multi-animal photo.
# V18 assigned a new observation at revision 1 (matched_revision defaults to
# -1). Automatic transfers keep this equality. A subsequent edit breaks it.
GROUPS = (
    """
    select p.category,p.id,p.grouping_version,min(f.created_at) as first_seen,
      case when count(f.id) between 1 and %(limit)s
      and not exists (select 1 from face_rejections r where r.person_id=p.id)
      and (%(receiving)s or not exists (
          select 1 from animal_group_rejections r where r.collection_id=p.collection_id
            and (r.person_id=p.id or r.target_id=p.id)))
      and not exists (select 1 from face_observations o where o.suggested_person_id=p.id)
      and not exists (select 1 from face_candidates k join face_observations src on src.id=k.face_id where k.person_id=p.id and not src.review_pending)
      and bool_and(
        f.revision>0 and (f.matched_revision=-f.revision
                          or (%(receiving)s and f.matched_revision=0))
        and f.appearance_embedding is not null
        and f.appearance_model is not distinct from %(model)s
        and not exists (select 1 from face_rejections r where r.face_id=f.id)
        and not exists (select 1 from face_observations other
                        where other.asset_id=f.asset_id and other.category=f.category
                              and other.id<>f.id)
        and exists (select 1 """
    + ACTIVE
    + """ and s.asset_id=f.asset_id and s.collection_id=f.collection_id and s.status='DONE'))
      then array_agg(f.appearance_embedding order by f.created_at,f.id) end as embeddings
    from face_people p left join face_observations f on f.person_id=p.id
    where p.collection_id=%(collection)s and p.placeholder and p.category<>'person'
      and p.grouping_version<=%(version)s """
)


def parameters(collection, version):
    return dict(
        collection=collection,
        version=version,
        limit=MAX_MEMBERS,
        model=APPEARANCE_FORMAT,
        receiving=False,
    )


def decode_samples(embeddings):
    if not embeddings:
        return None
    vectors = [decode_vector(data, 384) for data in embeddings]
    if any(vector is None for vector in vectors):
        return None
    return np.stack(vectors)


def comparison_score(db, collection, version, target, visual, decisive, added):
    """Confirm all members of a promising target before the first assignment."""
    row = db.execute(
        GROUPS + " and p.id=%(target)s group by p.id",
        dict(parameters(collection, version), target=target, receiving=decisive),
    ).fetchone()
    samples = decode_samples(row[-1]) if row else None
    if samples is not None and len(samples) + len(added) < MAX_MEMBERS:
        if added:
            samples = np.vstack((samples, added))
        return float((samples @ visual).min())
    return None


def rescore(db, collection, version, added, moves):
    """Refresh affected offers against planned membership before taking locks."""
    sources = {source: target for target, _, source in moves}
    changed = list(set(added) | set(sources.values()))
    if not changed:
        return [], []
    pairs = db.execute(
        """select person_id,target_id from animal_group_suggestions
           where collection_id=%s and (person_id=any(%s) or target_id=any(%s))""",
        (collection, changed, changed),
    ).fetchall()
    if not pairs:
        return [], []
    ids = {key for pair in pairs for key in pair} | set(sources)
    rows = db.execute(
        GROUPS + " and p.id=any(%(ids)s) group by p.id",
        dict(parameters(collection, version), ids=list(ids)),
    )
    samples = {}
    for _, key, _, _, embeddings in rows:
        group = decode_samples(embeddings)
        if group is not None:
            samples[key] = np.vstack((group, added[key])) if key in added else group
    for source, target in sources.items():
        group = samples.pop(source, None)
        if group is None:
            samples.pop(target, None)
        elif target in samples:
            samples[target] = np.vstack((samples[target], group))
    refreshed = []
    for left, right in pairs:
        if left not in samples or right not in samples:
            continue
        a, b = samples[left], samples[right]
        if len(a) + len(b) <= MAX_MEMBERS:
            score = float((a @ b.T).min())
            if REVIEW <= score < AUTO:
                refreshed.append((collection, left, right, score))
    return changed, refreshed


def plan_window(samples, pending, collection, batch, remaining, category):
    if not pending:
        return
    moves, offers = plan_matches(samples, pending, remaining, dogs=category == "dog")
    if not remaining():
        return
    # Finish transfers before checkpointing survivors and their suggestions.
    # A retry sees the committed membership of each unfinished group.
    transfers = [(owner, collection, key) for key, owner in sorted(moves.items())]
    for start in range(0, len(transfers), batch):
        if not remaining():
            return
        yield [], transfers[start : start + batch], [], False

    by_group = defaultdict(list)
    for (left, right), score in offers.items():
        source = left if left in pending else right
        by_group[source].append((collection, left, right, score))
    survivors = sorted(pending - moves.keys())
    for start in range(0, len(survivors), batch):
        if not remaining():
            return
        checked = survivors[start : start + batch]
        yield checked, [], [row for key in checked for row in by_group[key]], False


def merge_batches(db, collection, batch, remaining, version):
    # A held cursor keeps one ordered snapshot across publication transactions.
    with db.cursor(name="animal_groups", withhold=True) as rows:
        rows.itersize = 32
        rows.execute(
            "with candidates as ("
            + GROUPS
            + """
              and p.category in (select category from face_people
                  where collection_id=%(collection)s and placeholder
                    and grouping_version<%(version)s)
              group by p.id
            ), ranked as (
                select *,row_number() over (
                    partition by category,grouping_version order by first_seen desc,id desc
                ) as position
                from candidates where grouping_version<%(version)s or embeddings is not null
            )
            select category,id,grouping_version,embeddings from ranked
            where grouping_version<%(version)s or position<=%(history)s
            order by category,(grouping_version=%(version)s) desc,id""",
            dict(parameters(collection, version), history=HISTORY),
        )
        for category, species in groupby(rows, key=lambda row: row[0]):
            samples, pending = {}, set()
            size = 0
            for _, person, applied, embeddings in species:
                if not remaining():
                    return
                if max(len(pending), len(samples)) >= WINDOW or size >= VECTOR_LIMIT:
                    yield from plan_window(
                        samples, pending, collection, batch, remaining, category
                    )
                    if not remaining():
                        return
                    # Retain a bounded overlap for the next window.
                    samples = dict(list(samples.items())[-HISTORY:])
                    size = sum(map(len, samples.values()))
                    while size > VECTOR_LIMIT // 2:
                        size -= len(samples.pop(next(iter(samples))))
                    pending = set()
                if applied != version:
                    pending.add(person)
                vectors = decode_samples(embeddings)
                if vectors is not None:
                    samples[person] = vectors
                    size += len(vectors)
            yield from plan_window(
                samples, pending, collection, batch, remaining, category
            )
        if remaining():
            yield [], [], [], True
