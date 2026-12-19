"""Reconcile near-duplicate anonymous animal groups without re-reading photos."""

import numpy as np

from queue_store import ACTIVE, APPEARANCE_FORMAT, decode_vector

# A much stricter check than normal assignment. Every cross-group pair must
# qualify, so a chain of individually good matches can't join dissimilar pets.
NEAR_DUPLICATE = 0.95
MAX_MEMBERS = 64
HISTORY = 2048

# Only consider complete, active groups. In particular, never transfer a group
# with a missing vector, a manual decision or an ambiguous multi-animal photo.
# V18 assigned a new observation at revision 1 (matched_revision defaults to
# -1). Automatic transfers keep this equality. A subsequent edit breaks it.
GROUPS = (
    """
    select p.category,p.id,p.grouping_version,min(f.created_at) as first_seen,
      case when count(f.id) between 1 and %(limit)s
      and not exists (select 1 from face_rejections r where r.person_id=p.id)
      and not exists (select 1 from face_observations o where o.suggested_person_id=p.id)
      and not exists (select 1 from face_candidates k where k.person_id=p.id)
      and bool_and(
        f.revision>0 and f.matched_revision=-f.revision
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
    )


def decode_samples(embeddings):
    if not embeddings:
        return None
    vectors = [decode_vector(data, 384) for data in embeddings]
    if any(vector is None for vector in vectors):
        return None
    return np.stack(vectors)


def near_duplicate(db, collection, version, target, visual):
    """Confirm all members of a promising target before the first assignment."""
    row = db.execute(
        GROUPS + " and p.id=%(target)s group by p.id",
        dict(parameters(collection, version), target=target),
    ).fetchone()
    samples = decode_samples(row[-1]) if row else None
    if (
        samples is not None
        and len(samples) < MAX_MEMBERS
        and (samples @ visual >= NEAR_DUPLICATE).all()
    ):
        return target
    return None


class AnimalGroups:
    """Bound comparisons to recent groups of one species in one collection."""

    def __init__(self):
        self.first = np.empty((HISTORY, 384), dtype=np.float32)
        self.targets = {}
        self.slot = 0

    def remember(self, person, samples):
        self.targets[self.slot] = person, samples
        self.first[self.slot] = samples[0]
        self.slot = (self.slot + 1) % HISTORY

    def add(self, person, embeddings):
        samples = decode_samples(embeddings)
        if samples is None:
            return None
        # The first pair is a cheap necessary condition. Check every member
        # of surviving candidates, including merges planned earlier this pass.
        scores = self.first[: len(self.targets)] @ samples[0]
        match = None
        for index in np.flatnonzero(scores >= NEAR_DUPLICATE):
            target, previous = self.targets[index]
            if len(previous) + len(samples) > MAX_MEMBERS:
                continue
            if (previous @ samples.T >= NEAR_DUPLICATE).all():
                if match is not None:
                    match = None
                    break
                match = (index, target, previous)
        if match is not None:
            index, target, previous = match
            self.targets[index] = target, np.concatenate((previous, samples))
            return target
        self.remember(person, samples)
        return None


def merge_batches(db, collection, batch, remaining, version):
    # A held cursor keeps a single ordered snapshot across short publication
    # transactions without loading an entire collection of vectors into RAM.
    with db.cursor(name="animal_groups", withhold=True) as rows:
        rows.itersize = 32
        # Only species with pending work need references. Completed groups
        # seed the rolling window, never becoming merge sources again.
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
            order by category,first_seen,id""",
            dict(parameters(collection, version), history=HISTORY),
        )
        category = None
        checked, moves = [], []
        for species, person, applied, embeddings in rows:
            if not remaining():
                if checked:
                    yield checked, moves, False
                return
            if species != category:
                groups = AnimalGroups()
                category = species
            if applied == version:
                samples = decode_samples(embeddings)
                if samples is not None:
                    groups.remember(person, samples)
                continue
            checked.append(person)
            target = groups.add(person, embeddings)
            if target is not None:
                moves.append((target, collection, person))
            if len(checked) == batch:
                yield checked, moves, False
                checked, moves = [], []
        yield checked, moves, True
