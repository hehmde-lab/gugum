"""Group previously unassigned detections, including ones from earlier runs."""

from collections import Counter, defaultdict, deque
from uuid import uuid4

from animal_groups import comparison_score, merge_batches, rescore
from animal_matches import AUTO, LEAD
from duplicates import deduplicate
from queue_store import ACTIVE_IMAGE, SOURCES, lock_collection, vectors
from recognition import MIN_LEAD
from group_plan import Detection, people, animals, remove_singletons, candidates

# Bump only when existing assignments need another historical pass.
GROUPING_ALGORITHM_VERSION = 5
HUMAN_GROUPING_VERSION = 4

# Category is an internal matching boundary. Only individual groups get labels.
LABELS = {
    "person": "Людина",
    "bird": "Птах",
    "cat": "Кіт",
    "dog": "Собака",
    "horse": "Кінь",
    "sheep": "Вівця",
    "cow": "Корова",
    "elephant": "Слон",
    "bear": "Ведмідь",
    "zebra": "Зебра",
    "giraffe": "Жирафа",
}

OBSERVATIONS = (
    SOURCES
    + " join face_observations f on f.asset_id=s.asset_id and f.collection_id=s.collection_id "
    + ACTIVE_IMAGE
    + " and s.status='DONE' "
)


class Groups:
    def __init__(self, db, collection, rows, named, include_named):
        self.db = db
        self.collection = collection
        self.named = named if include_named else set()
        self.provisional = set()
        self.samples = defaultdict(lambda: deque(maxlen=5))
        for row in rows:
            if (
                row.owner
                and row.visual is not None
                and (include_named or row.owner not in named)
            ):
                self.samples[row.owner].append(row.visual)

    def animal(self, visual, changed):
        scores = {
            key: max(float(visual @ v) for v in samples)
            for key, samples in self.samples.items()
        }
        ranked = sorted(scores, key=lambda key: (-scores[key], key))
        if not ranked or scores[ranked[0]] < AUTO:
            return None, 0
        target = ranked[0]
        gap = scores[target] - scores[ranked[1]] if len(ranked) > 1 else 1
        if target in self.named:
            return (target if gap >= MIN_LEAD else None), GROUPING_ALGORITHM_VERSION
        if len(ranked) > 1 and scores[ranked[1]] >= AUTO and gap < LEAD:
            if all(key in self.provisional for key in ranked if scores[key] >= AUTO):
                return None, 0
            return None, GROUPING_ALGORITHM_VERSION
        if target in self.provisional:
            return None, 0
        score = comparison_score(
            self.db,
            self.collection,
            GROUPING_ALGORITHM_VERSION,
            target,
            visual,
            gap >= MIN_LEAD,
            changed.get(target, []),
        )
        if score is None:
            return None, GROUPING_ALGORITHM_VERSION
        if score < AUTO:
            return None, 0
        return target, GROUPING_ALGORITHM_VERSION


def load_rows(db, collection, category):
    raw = db.execute(
        """select f.asset_id,f.id,f.person_id,f.revision,f.review_pending,f.fallback_face,
        array(select person_id from face_rejections where face_id=f.id),
        not exists(select 1 from face_observations other where other.asset_id=f.asset_id
                   and other.category=f.category and other.id<>f.id),
        p.placeholder,p.grouping_version,f.matched_revision,
        (select count(*) from face_observations all_rows where all_rows.collection_id=f.collection_id and all_rows.person_id=f.person_id),
        exists(select 1 from face_rejections r where r.person_id=p.id)
        or exists(select 1 from animal_group_rejections r where r.person_id=p.id or r.target_id=p.id)
        or exists(select 1 from face_observations s2 where s2.collection_id=f.collection_id and s2.suggested_person_id=p.id),
        f.model,f.embedding,f.appearance_model,f.appearance_embedding """
        + SOURCES
        + """ join face_observations f on f.asset_id=s.asset_id and f.collection_id=s.collection_id
        left join face_people p on p.id=f.person_id """
        + ACTIVE_IMAGE
        + """ and s.status='DONE' and f.collection_id=%s and f.category=%s order by f.created_at,f.asset_id,f.id""",
        (collection, category),
    )
    rows = []
    named = set()
    protected = set()
    totals = {}
    for (
        asset,
        key,
        owner,
        revision,
        pending,
        fallback,
        rejected,
        single,
        placeholder,
        version,
        marker,
        count,
        referenced,
        *data,
    ) in raw:
        facial, visual = vectors(*data)
        if owner:
            totals[owner] = count
            if not placeholder:
                named.add(owner)
            if (
                not placeholder
                or version > GROUPING_ALGORITHM_VERSION
                or revision <= 0
                or marker != -revision
                or rejected
                or referenced
                or (
                    category == "person"
                    and count > 1
                    and facial is None
                    and visual is None
                )
            ):
                protected.add(owner)
        rows.append(
            Detection(
                asset,
                key,
                owner,
                revision,
                pending,
                fallback,
                rejected,
                single,
                False,
                facial,
                visual,
                automatic=bool(placeholder and revision > 0 and marker == -revision),
            )
        )
    active = Counter(r.owner for r in rows)
    for row in rows:
        row.protected = bool(
            row.owner
            and (row.owner in protected or active[row.owner] != totals[row.owner])
        )
    return rows, named


def group_observations(db, batch, remaining, include_named):
    # Revisit unresolved detections only when new evidence arrives. A trash
    # or move can also leave a previously valid automatic group with one photo.
    work = db.execute(
        """select distinct f.collection_id,f.category """
        + OBSERVATIONS
        + """
      and c.grouping_version<=%s and (
        (f.person_id is null and not f.review_pending)
        or exists(select 1 from face_people p where p.id=f.person_id and p.placeholder
            and p.grouping_version<=%s and (
             (p.category='person' and p.grouping_version<%s)
             or (not f.review_pending and f.revision>0 and f.matched_revision=-f.revision
                 and not exists(select 1 from face_rejections r where r.face_id=f.id or r.person_id=p.id)
                 and not exists(select 1 from animal_group_rejections r where r.person_id=p.id or r.target_id=p.id)
                 and not exists(select 1 from face_observations r where r.suggested_person_id=p.id)
                 and not exists
                 (select 1 from face_observations o where o.collection_id=p.collection_id and o.person_id=p.id and o.id<>f.id))
            ))) order by 1,2""",
        (
            GROUPING_ALGORITHM_VERSION,
            GROUPING_ALGORITHM_VERSION,
            HUMAN_GROUPING_VERSION,
        ),
    ).fetchall()
    for collection, category in work:
        if not remaining():
            return
        state = db.execute(
            "select face_generation,face_revision from memory_collections where id=%s",
            (collection,),
        ).fetchone()
        if not state:
            continue
        rows, named = load_rows(db, collection, category)
        targets = {r.key: r.owner for r in rows}
        refresh, offers = [], []
        if category == "person":
            people(rows, targets, named, include_named, remaining)
        else:
            groups = Groups(db, collection, rows, named, include_named)
            changed = animals(rows, targets, groups, remaining)
            refresh, offers = rescore(
                db, collection, GROUPING_ALGORITHM_VERSION, changed, []
            )
        # Keep the internal identity for future matches. Only visible groups
        # can supply portraits or be offered as manual assignment targets.
        visible = targets.copy()
        remove_singletons(rows, visible)
        choices = candidates(rows, visible, named, include_named, remaining)
        pending = {k for k, v in visible.items() if v is None}
        reserved = set(targets.values())
        for row in rows:
            if not targets[row.key]:
                owner = (
                    row.owner
                    if row.owner and row.owner not in reserved
                    else str(uuid4())
                )
                targets[row.key] = owner
                reserved.add(owner)
        if not remaining():
            return
        with db.transaction():
            if lock_collection(db, collection) != state:
                continue
            store_suggestions(db, collection, refresh, offers)
            publish_groups(db, collection, category, rows, targets, choices, pending)


def publish_groups(db, collection, category, rows, targets, choices, pending):
    existing = {r.owner for r in rows if r.owner}
    planned = {p for p in targets.values() if p}
    names = {
        r[0]
        for r in db.execute(
            "select name from face_people where collection_id=%s", (collection,)
        )
    }
    number = 1
    new = []
    blocked = {
        targets[r.key]
        for r in rows
        if r.key in pending and (not r.single or r.rejected or not r.allow_merge)
    }
    for person in sorted(planned - existing):
        while f"{LABELS[category]} {number}" in names:
            number += 1
        new.append(
            (
                collection,
                person,
                f"{LABELS[category]} {number}",
                category,
                HUMAN_GROUPING_VERSION
                if category == "person"
                else GROUPING_ALGORITHM_VERSION
                if person in blocked
                else 0,
            )
        )
        number += 1
    updates = []
    suggestions = []
    for row in rows:
        target = targets[row.key]
        if target == row.owner and not row.pending and row.key not in pending:
            continue
        updates.append((target, row.key in pending, collection, row.key))
        for pos, key in enumerate(choices.get(row.key, []), 1):
            suggestions.append(
                (collection, row.key, key, category, pos, row.revision + 1)
            )
    if category == "person":
        db.execute(
            """update face_people set grouping_version=%s where collection_id=%s
            and placeholder and category='person' and grouping_version<%s""",
            (HUMAN_GROUPING_VERSION, collection, HUMAN_GROUPING_VERSION),
        )
    if not updates:
        return
    with db.cursor() as cursor:
        cursor.executemany(
            """insert into face_people(collection_id,id,name,category,placeholder,grouping_version)
            values(%s,%s,%s,%s,true,%s)""",
            new,
        )
        db.execute(
            "delete from face_candidates where face_id=any(%s)",
            ([r[-1] for r in updates],),
        )
        cursor.executemany(
            """update face_observations set person_id=%s,review_pending=%s,
            suggested_person_id=null,revision=revision+1,matched_revision=-(revision+1)
            where collection_id=%s and id=%s""",
            updates,
        )
        db.execute(
            """delete from face_people where collection_id=%s and placeholder and id=any(%s)
               and not exists(select 1 from face_observations f where f.collection_id=face_people.collection_id and f.person_id=face_people.id)""",
            (collection, list(existing - planned)),
        )
        cursor.executemany(
            """insert into face_candidates(collection_id,face_id,person_id,category,
             position_index,level,observation_revision) values(%s,%s,%s,%s,%s,'UNCERTAIN',%s)""",
            suggestions,
        )
    db.execute(
        "update memory_collections set face_revision=face_revision+1 where id=%s",
        (collection,),
    )


def reconcile_animals(db, batch, remaining):
    if not remaining():
        return
    version = GROUPING_ALGORITHM_VERSION
    collections = db.execute(
        """
        select c.id,c.face_generation,c.face_revision,c.grouping_version from memory_collections c
        where c.grouping_version<%s or (c.grouping_version=%s and exists (
            select 1 from face_people p where p.collection_id=c.id and p.grouping_version<%s
              and p.placeholder and p.category<>'person'
        )) order by c.id
        """,
        (version, version, version),
    ).fetchall()
    for collection, generation, revision, applied in collections:
        if not remaining():
            return
        if applied < version:
            if not deduplicate(db, collection, batch, remaining):
                continue
            current = db.execute(
                "select face_generation,face_revision from memory_collections where id=%s",
                (collection,),
            ).fetchone()
            if not current:
                continue
            generation, revision = current
        for checked, moves, suggestions, complete in merge_batches(
            db, collection, batch, remaining, version
        ):
            refresh, offers = rescore(db, collection, version, {}, moves)
            with db.transaction():
                if lock_collection(db, collection) != (generation, revision):
                    break
                if moves:
                    apply_moves(db, collection, moves)
                store_suggestions(db, collection, refresh, offers + suggestions)
                if moves or suggestions:
                    db.execute(
                        "update memory_collections set face_revision=face_revision+1 where id=%s",
                        (collection,),
                    )
                    revision += 1
                if checked:
                    db.execute(
                        """update face_people set grouping_version=%s where collection_id=%s
                           and id=any(%s) and grouping_version<%s""",
                        (version, collection, checked, version),
                    )
                if complete:
                    db.execute(
                        """update memory_collections set grouping_version=%s
                           where id=%s and grouping_version<%s""",
                        (version, collection, version),
                    )


def store_suggestions(db, collection, refresh, offers):
    if refresh:
        db.execute(
            """delete from animal_group_suggestions where collection_id=%s
               and (person_id=any(%s) or target_id=any(%s))""",
            (collection, refresh, refresh),
        )
    if offers:
        with db.cursor() as cursor:
            cursor.executemany(
                """insert into animal_group_suggestions(collection_id,person_id,target_id,score)
                   values (%s,%s,%s,%s) on conflict (collection_id,person_id,target_id)
                   do update set score=excluded.score""",
                offers,
            )


def apply_moves(db, collection, moves):
    affected = list({key for target, _, source in moves for key in (target, source)})
    db.execute(
        """delete from face_candidates where collection_id=%s and face_id in
               (select id from face_observations where collection_id=%s and person_id=any(%s))""",
        (collection, collection, affected),
    )
    db.execute(
        """update face_observations set review_pending=false,revision=revision+1,matched_revision=-(revision+1)
                   where collection_id=%s and review_pending and person_id=any(%s)""",
        (collection, [target for target, _, _ in moves]),
    )
    with db.cursor() as cursor:
        cursor.executemany(
            """update face_observations
               set person_id=%s,review_pending=false,revision=revision+1,matched_revision=-(revision+1)
               where collection_id=%s and person_id=%s""",
            moves,
        )
    db.execute(
        "delete from face_people where collection_id=%s and placeholder and id=any(%s)",
        (collection, [source for _, _, source in moves]),
    )
