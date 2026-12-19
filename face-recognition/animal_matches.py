"""Rank whole animal groups before applying matches, independently of scan order."""

import numpy as np

# Compare in the same precision as the model, including an exact float32 0.90.
AUTO = float(np.float32(0.90))
REVIEW = float(np.float32(0.80))
MAX_MEMBERS = 64
LEAD = 0.02
DOG_PAIR = float(np.float32(0.82))
DOG_LEAD = 0.04


def dog_pairs(samples, pending, remaining):
    """Only two isolated singletons can use the lower dog threshold."""
    ids = sorted(samples)
    if len(ids) < 2:
        return
    sizes = np.array([len(samples[key]) for key in ids])
    starts = np.cumsum(sizes) - sizes
    vectors = np.concatenate([samples[key] for key in ids])
    singles = np.flatnonzero(sizes == 1)
    choices = {}
    for start in range(0, len(singles), 32):
        if not remaining():
            return
        block = singles[start : start + 32]
        # Even one similar member of another group can veto a weak match.
        scores = np.maximum.reduceat(vectors[starts[block]] @ vectors.T, starts, axis=1)
        for i, row in zip(block, scores, strict=True):
            row[i] = -1
            j = int(row.argmax())
            score = float(row[j])
            if sizes[j] != 1 or not DOG_PAIR <= score < AUTO:
                continue
            row[j] = -1
            if score - float(row.max()) < DOG_LEAD:
                continue
            a, b = ids[i], ids[j]
            choices[a] = b
            if choices.get(b) == a and (a in pending or b in pending):
                yield (b, a) if a in pending else (a, b)


def rankings(samples, pending, remaining):
    """Yield best and second-best scores. Reduce blocks, never an NxN archive."""
    if not samples:
        return
    ids = sorted(samples)
    sizes = np.array([len(samples[key]) for key in ids])
    starts = np.cumsum(sizes) - sizes
    vectors = np.concatenate([samples[key] for key in ids])
    sources = [i for i, key in enumerate(ids) if key in pending]
    for start in range(0, len(sources), 8):
        if not remaining():
            return
        block = sources[start : start + 8]
        rows = np.concatenate([samples[ids[i]] for i in block])
        # Cosine of the least similar cross-group pair. A shared background
        # in just one observation cannot connect two otherwise different pets.
        scores = np.minimum.reduceat(rows @ vectors.T, starts, axis=1)
        scores = np.minimum.reduceat(scores, np.cumsum(sizes[block]) - sizes[block])
        for i, row in zip(block, scores, strict=True):
            row[i] = -1
            row[sizes + sizes[i] > MAX_MEMBERS] = -1
            best = int(row.argmax())
            score = float(row[best])
            if score < REVIEW:
                continue
            row[best] = -1
            second = int(row.argmax())
            yield ids[i], ids[best], score, ids[second], float(row[second])


def apply_links(samples, pending, ranked, members, owners):
    links, ambiguous = [], set()
    for key, best, score, other, runner in ranked:
        if score < AUTO:
            continue
        # A close tie is acceptable only within a mutually compatible cluster
        # of pending groups. Never break a tie between established pets by ID.
        if (
            runner >= AUTO
            and score - runner < LEAD
            and (
                best not in pending
                or other not in pending
                or float((samples[best] @ samples[other].T).min()) < AUTO
            )
        ):
            ambiguous.add(key)
        else:
            links.append((-score, key, best))

    for _, left, right in sorted(links):
        a, b = owners[left], owners[right]
        if a == b or a in ambiguous or b in ambiguous:
            continue
        if a not in pending and b not in pending:
            continue
        if len(samples[a]) + len(samples[b]) > MAX_MEMBERS:
            continue
        if float((samples[a] @ samples[b].T).min()) < AUTO:
            continue
        # Retain an established ID, otherwise use a stable tiebreaker.
        if b not in pending or (a in pending and b < a):
            a, b = b, a
        for key in members[b]:
            owners[key] = a
        members[a].extend(members.pop(b))
        samples[a] = np.concatenate((samples[a], samples.pop(b)))


def plan_matches(samples, pending, remaining, *, dogs=False):
    """Take strongest links first, never combining two established identities."""
    owners = {key: key for key in samples}
    members = {key: [key] for key in samples}
    if dogs:
        # Decide once against the original competition, before stronger
        # groups coalesce. Never grow a chain at the lower threshold.
        pairs = list(dog_pairs(samples, pending, remaining))
        for target, source in pairs:
            owners[source] = target
            members[target].extend(members.pop(source))
            samples[target] = np.concatenate((samples[target], samples.pop(source)))
    # Two disjoint best pairs may still be one pet. Each successful round
    # removes at least one group. Stop when no eligible links remain.
    while True:
        count = len(samples)
        ranked = list(rankings(samples, pending, remaining))
        if not remaining():
            return {}, {}
        apply_links(samples, pending, ranked, members, owners)
        if len(samples) == count:
            break

    # Score suggestions only against the final membership, never a group
    # scheduled for removal. Both directions collapse to one review pair.
    offers = {}
    for key, target, score, _, _ in ranked:
        if REVIEW <= score < AUTO:
            pair = tuple(sorted((key, target)))
            offers.setdefault(pair, score)
    return {key: owner for key, owner in owners.items() if key != owner}, offers
