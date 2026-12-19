"""Batch SFace matching with a hard cannot-link constraint for each photo."""

from collections import defaultdict
from heapq import merge

import numpy as np

# Keep the two float32 matrices below 128 MiB even during a large import.
WINDOW = 3840
LINK = float(np.float32(0.55))
MIN_MEAN = 0.35
SUPPORT = 0.50


def average_link(scores, assets, remaining):
    """Reciprocal nearest-neighbour chain for average linkage.

    A forbidden edge stays forbidden after every weighted average. In
    particular a third photo can never bridge two people in the same shot.
    """
    rows = scores.copy()
    by_asset = defaultdict(list)
    for i, asset in enumerate(assets):
        by_asset[asset].append(i)
    for indexes in by_asset.values():
        rows[np.ix_(indexes, indexes)] = -np.inf
    groups = {i: [i] for i in range(len(rows))}
    active = set(groups)
    chain = []
    while active and remaining():
        if not chain:
            chain.append(min(active))
        i = chain[-1]
        j = int(rows[i].argmax())
        if rows[i, j] < LINK:
            active.remove(i)
            rows[:, i] = -np.inf
            chain.pop()
            continue
        if len(chain) < 2 or rows[i, j] > rows[i, chain[-2]]:
            chain.append(j)
            continue
        chain.pop()
        j = chain.pop()
        a, b = len(groups[i]), len(groups[j])
        rows[j] = (a * rows[i] + b * rows[j]) / (a + b)
        rows[:, j] = rows[j]
        rows[i, :] = rows[:, i] = -np.inf
        active.remove(i)
        groups[j].extend(groups.pop(i))
    return groups


def links(scores, groups):
    # Rank the strongest edge between each pair of initial groups. Sorting
    # compact index arrays avoids a Python tuple per pair for dense batches.
    order = np.array([i for group in groups.values() for i in group])
    starts = np.cumsum([0] + [len(g) for g in groups.values()])[:-1]
    keys = list(groups)

    def row(i):
        peak = np.maximum.reduceat(scores[groups[keys[i]]].max(axis=0)[order], starts)
        eligible = np.flatnonzero(peak[i + 1 :] >= LINK) + i + 1
        for j in eligible[np.argsort(-peak[eligible], kind="stable")]:
            yield -float(peak[j]), keys[i], keys[j]

    yield from merge(*(row(i) for i in range(len(keys))))


def cluster(vectors, assets, remaining):
    """Return groups of indices. The caller discards plans on timeout."""
    if not len(vectors):
        return []
    scores = vectors @ vectors.T
    groups = average_link(scores, assets, remaining)
    if not remaining():
        return []
    owners = {key: key for key in groups}
    photos = {k: {assets[i] for i in v} for k, v in groups.items()}
    for _, left, right in links(scores, groups.copy()):
        if not remaining():
            return []
        a, b = owners[left], owners[right]
        if a == b or photos[a] & photos[b]:
            continue
        u, v = groups[a], groups[b]
        cross = scores[np.ix_(u, v)]
        if cross.mean() < MIN_MEAN:
            continue
        if min(len(u), len(v)) >= 2 and np.count_nonzero(cross >= SUPPORT) < 2:
            continue
        groups[a].extend(groups.pop(b))
        photos[a].update(photos.pop(b))
        for key, owner in owners.items():
            if owner == b:
                owners[key] = a
    return list(groups.values())


def retry_match(face, appearance, references):
    """Only attach a second-pass face to a primary match, never bridge groups."""
    scores = defaultdict(lambda: -1.0)
    supported = set()
    for key, other, visual in references:
        if other is None:
            continue
        facial = float(face @ other)
        score = facial
        if appearance is not None and visual is not None:
            score = 0.7 * facial + 0.3 * float(appearance @ visual)
        scores[key] = max(scores[key], score)
        if score >= 0.475 and facial >= 0.20:
            supported.add(key)
    ranked = sorted(scores, key=scores.get, reverse=True)
    if not ranked or ranked[0] not in supported:
        return None
    if len(ranked) > 1 and scores[ranked[0]] - scores[ranked[1]] < 0.05:
        return None
    return ranked[0]
