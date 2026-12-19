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
ELIGIBLE = (
    """
    select p.category,p.id,array_agg(f.appearance_embedding order by f.created_at,f.id)
    from face_people p join face_observations f on f.person_id=p.id
    where p.collection_id=%s and p.placeholder and p.category<>'person'
      and not exists (select 1 from face_rejections r where r.person_id=p.id)
      and not exists (select 1 from face_observations o where o.suggested_person_id=p.id)
      and not exists (select 1 from face_candidates k where k.person_id=p.id)
    group by p.id
    having count(*)<=%s and bool_and(
        f.revision>0 and f.matched_revision=-f.revision
        and f.appearance_embedding is not null
        and f.appearance_model is not distinct from %s
        and not exists (select 1 from face_rejections r where r.face_id=f.id)
        and not exists (select 1 from face_observations other
                        where other.asset_id=f.asset_id and other.category=f.category
                              and other.id<>f.id)
        and exists (select 1 """
    + ACTIVE
    + """ and s.asset_id=f.asset_id and s.collection_id=f.collection_id and s.status='DONE'))
    order by p.category,min(f.created_at),p.id"""
)


class AnimalGroups:
    """Bound comparisons to recent groups of one species in one collection."""

    def __init__(self):
        self.first = np.empty((HISTORY, 384), dtype=np.float32)
        self.targets = {}
        self.slot = 0

    def add(self, person, embeddings):
        vectors = [decode_vector(data, 384) for data in embeddings]
        if any(vector is None for vector in vectors):
            return None
        samples = np.stack(vectors)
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
        self.targets[self.slot] = person, samples
        self.first[self.slot] = samples[0]
        self.slot = (self.slot + 1) % HISTORY
        return None


def merge_batches(db, collection, batch, remaining):
    # A held cursor keeps a single ordered snapshot across short publication
    # transactions without loading an entire collection of vectors into RAM.
    with db.cursor(name="animal_groups", withhold=True) as rows:
        rows.itersize = 32
        rows.execute(ELIGIBLE, (collection, MAX_MEMBERS, APPEARANCE_FORMAT))
        category = None
        moves = []
        for species, person, embeddings in rows:
            if not remaining():
                break
            if species != category:
                groups = AnimalGroups()
                category = species
            target = groups.add(person, embeddings)
            if target is not None:
                moves.append((target, collection, person))
                if len(moves) == batch:
                    yield moves
                    moves = []
        if moves:
            yield moves
