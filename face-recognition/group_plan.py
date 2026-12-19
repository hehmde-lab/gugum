"""Plan assignments and review choices off-lock, scoped to one category."""

from collections import Counter, defaultdict
from dataclasses import dataclass
from uuid import uuid4

import numpy as np

from animal_groups import WINDOW as ANIMAL_WINDOW
from animal_matches import plan_matches
from human_matches import WINDOW, cluster, retry_match
from recognition import MIN_LEAD, MIN_SCORE


@dataclass
class Detection:
    asset: str
    key: str
    owner: str | None
    revision: int
    pending: bool
    fallback: bool
    rejected: list
    single: bool
    protected: bool
    face: np.ndarray | None
    visual: np.ndarray | None
    allow_merge: bool = True
    automatic: bool = False


def examples(rows, targets, named, include_named):
    return [
        (targets[r.key], r.face, r.visual)
        for r in rows
        if targets[r.key]
        and not r.fallback
        and (include_named or targets[r.key] not in named)
    ]


def present(rows, targets):
    used = defaultdict(set)
    for row in rows:
        if targets[row.key]:
            used[row.asset].add(targets[row.key])
    return used


def fixed_match(row, refs, used):
    # Strong facial evidence is authoritative. Never promote a runner-up
    # after excluding a rejected or already present identity.
    scores = defaultdict(lambda: -1.0)
    for key, face, _ in refs:
        if face is not None:
            scores[key] = max(scores[key], float(row.face @ face))
    ranked = sorted(scores, key=scores.get, reverse=True)
    if not ranked or scores[ranked[0]] < MIN_SCORE or ranked[0] in used:
        return None
    if len(ranked) > 1 and scores[ranked[0]] - scores[ranked[1]] < MIN_LEAD:
        return None
    return ranked[0], scores[ranked[0]]


def people(rows, targets, named, include_named, remaining):
    # Keep names, manual moves, rejections and incomplete historical groups
    # fixed. Recover stable IDs for automatic groups by maximum overlap.
    movable = [r for r in rows if not r.protected and not r.rejected]
    for row in movable:
        targets[row.key] = None
    used = present(rows, targets)
    reserved = {p for p in targets.values() if p}
    primary = [r for r in movable if r.face is not None and not r.fallback]
    start = 0
    while start < len(primary):
        stop = min(start + WINDOW, len(primary))
        # The SQL order keeps all detections from an asset adjacent.
        while (
            stop < len(primary)
            and stop > start
            and primary[stop - 1].asset == primary[stop].asset
        ):
            stop -= 1
        if stop == start:
            stop = start + WINDOW
        refs = examples(rows, targets, named, include_named)
        proposals = defaultdict(list)
        block = primary[start:stop]
        start = stop
        for row in block:
            if not remaining():
                return
            match = fixed_match(row, refs, used[row.asset])
            if match:
                target, score = match
                proposals[row.asset, target].append((score, row))
        for (asset, target), matches in proposals.items():
            matches.sort(key=lambda item: item[0], reverse=True)
            if len(matches) > 1 and matches[0][0] - matches[1][0] < MIN_LEAD:
                continue
            targets[matches[0][1].key] = target
            used[asset].add(target)
        window = [r for r in block if targets[r.key] is None]
        if not window:
            continue
        batches = cluster(
            np.stack([r.face for r in window]), [r.asset for r in window], remaining
        )
        for members in sorted(batches, key=len, reverse=True):
            votes = Counter(
                window[i].owner
                for i in members
                if window[i].owner and window[i].owner not in reserved
            )
            key = votes.most_common(1)[0][0] if votes else str(uuid4())
            reserved.add(key)
            for i in members:
                row = window[i]
                targets[row.key] = key
                used[row.asset].add(key)
    refs = examples(rows, targets, named, include_named)
    for row in movable:
        if not remaining():
            return
        if row.fallback and row.face is not None:
            target = retry_match(row.face, row.visual, refs)
            if target and target not in used[row.asset]:
                targets[row.key] = target
                used[row.asset].add(target)


def animals(rows, targets, groups, remaining):
    # Keep the v3 complete-link and ambiguity rules. Pending observations
    # compete in memory, without publishing a temporary one-photo identity.
    changed = defaultdict(list)
    pending = []
    for row in rows:
        if not remaining():
            return changed
        if row.owner or not row.single or row.rejected or row.visual is None:
            continue
        target, version = groups.animal(row.visual, changed)
        if target:
            targets[row.key] = target
            groups.samples[target].append(row.visual)
            if target not in groups.named:
                changed[target].append(row.visual)
        else:
            # Even an unresolved observation must compete with named pets
            # for the next match. Never promote a runner-up after a tie.
            temporary = str(uuid4())
            groups.samples[temporary].append(row.visual)
            if version == 0:
                groups.provisional.add(temporary)
                pending.append(row)
            else:
                row.allow_merge = False
    for start in range(0, len(pending), ANIMAL_WINDOW):
        window = pending[start : start + ANIMAL_WINDOW]
        samples = {r.key: r.visual[None, :] for r in window}
        moves, _ = plan_matches(samples, set(samples), remaining)
        keys = {}
        for row in window:
            owner = moves.get(row.key, row.key)
            if owner not in keys:
                keys[owner] = str(uuid4())
            targets[row.key] = keys[owner]
    return changed


def remove_singletons(rows, targets):
    counts = Counter(targets.values())
    for row in rows:
        if (not row.protected or row.automatic) and counts[targets[row.key]] == 1:
            targets[row.key] = None


def candidates(rows, targets, named, include_named, remaining):
    """Rank at most three same-category groups per unassigned detection."""
    used = present(rows, targets)
    refs = examples(rows, targets, named, include_named)
    result = {}
    for column, width in ((1, 128), (2, 384)):
        samples = [(ref[0], ref[column]) for ref in refs if ref[column] is not None]
        if not samples:
            continue
        keys, index = np.unique([key for key, _ in samples], return_inverse=True)
        vectors = np.stack([v for _, v in samples])
        queries = [
            (r, r.face if width == 128 else r.visual)
            for r in rows
            if not targets[r.key] and r.key not in result
        ]
        queries = [(r, v) for r, v in queries if v is not None]
        for start in range(0, len(queries), 32):
            if not remaining():
                return {}
            block = queries[start : start + 32]
            scores = np.stack([v for _, v in block]) @ vectors.T
            for (row, _), values in zip(block, scores, strict=True):
                best = np.full(len(keys), -np.inf)
                np.maximum.at(best, index, values)
                avoid = used[row.asset] | set(row.rejected)
                choices = []
                for j in np.argsort(-best, kind="stable"):
                    if best[j] <= 0:
                        break
                    if keys[j] not in avoid:
                        choices.append(str(keys[j]))
                        if len(choices) == 3:
                            break
                if choices:
                    result[row.key] = choices
    return result
