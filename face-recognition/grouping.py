"""Group previously unassigned detections, including ones from earlier runs."""

from collections import defaultdict, deque
from uuid import uuid4

from animal_groups import comparison_score, merge_batches, rescore
from animal_matches import AUTO, LEAD
from duplicates import deduplicate
from queue_store import ACTIVE_IMAGE, SOURCES, lock_collection, vectors
from recognition import MIN_LEAD, identify

# Bump only when existing assignments need another historical pass.
GROUPING_ALGORITHM_VERSION = 3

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
    def __init__(self, db, collection, include_named):
        self.db = db
        self.collection = collection
        people = db.execute(
            "select id,name,placeholder,grouping_version from face_people where collection_id=%s",
            (collection,),
        ).fetchall()
        self.names = {name for _, name, _, _ in people}
        self.named = {key for key, _, placeholder, _ in people if not placeholder}
        self.pending = {
            key
            for key, _, placeholder, version in people
            if placeholder and version < GROUPING_ALGORITHM_VERSION
        }
        self.next_number = defaultdict(lambda: 1)
        self.examples = defaultdict(lambda: defaultdict(lambda: deque(maxlen=5)))
        rows = db.execute(
            """select category,person_id,model,embedding,appearance_model,appearance_embedding from (
                select f.category,f.person_id,f.model,f.embedding,f.appearance_model,f.appearance_embedding,
                       row_number() over (partition by f.person_id order by f.created_at desc,f.id) as rank """
            + OBSERVATIONS
            + """ and f.collection_id=%s and f.person_id is not null
                  and (f.embedding is not null or f.appearance_embedding is not null)
                  and (%s or exists (select 1 from face_people p where p.id=f.person_id and p.placeholder))
                ) refs where rank<=5 order by rank desc""",
            (collection, include_named),
        )
        for category, person, *data in rows:
            self.examples[category][person].append(vectors(*data))

    def placeholder(self, category):
        while True:
            name = f"{LABELS[category]} {self.next_number[category]}"
            self.next_number[category] += 1
            if name not in self.names:
                self.names.add(name)
                return name

    def animal(self, visual, references, changed):
        scores = defaultdict(lambda: -1.0)
        for key, _, sample in references:
            if sample is not None:
                scores[key] = max(scores[key], float(visual @ sample))
        ranked = sorted(scores, key=lambda key: (-scores[key], key))
        if not ranked or scores[ranked[0]] < AUTO:
            # Include unresolved new groups in the joint ranking after commit.
            return None, 0
        target = ranked[0]
        gap = scores[target] - scores[ranked[1]] if len(ranked) > 1 else 1
        if target in self.named:
            # A named pet still needs the normal lead. Never promote a runner-up.
            return (target if gap >= MIN_LEAD else None), GROUPING_ALGORITHM_VERSION
        if len(ranked) > 1 and scores[ranked[1]] >= AUTO and gap < LEAD:
            if all(key in self.pending for key in ranked if scores[key] >= AUTO):
                return None, 0
            return None, GROUPING_ALGORITHM_VERSION
        if target in self.pending:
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
            # The leading candidate is protected or missing evidence.
            return None, GROUPING_ALGORITHM_VERSION
        if score < AUTO:
            return None, 0
        return target, GROUPING_ALGORITHM_VERSION

    def assign(self, rows):
        decisions = []
        used = defaultdict(set)
        changed = defaultdict(list)
        for asset, face, category, *data, rejected, present, single in rows:
            facial, visual = vectors(*data)
            examples = self.examples[category]
            used[asset].update(present)
            references = [
                (person, f, a)
                for person, samples in examples.items()
                if person not in used[asset]
                for f, a in samples
            ]
            person = None
            version = GROUPING_ALGORITHM_VERSION
            if category == "person":
                person = identify(facial, visual, references, rejected).suggestion
            elif single and not rejected and visual is not None:
                person, version = self.animal(visual, references, changed)
            name = None
            if person is None:
                person = str(uuid4())
                name = self.placeholder(category)
                if version == 0:
                    self.pending.add(person)
            elif category != "person" and person not in self.named:
                changed[person].append(visual)
            used[asset].add(person)
            # Make each new group usable immediately, even within the first batch.
            if facial is not None or visual is not None:
                examples[person].append((facial, visual))
            decisions.append((face, category, person, name, version))
        return decisions, changed


def group_observations(db, batch, remaining, include_named):
    collections = db.execute(
        "select distinct c.id,c.face_generation,c.face_revision "
        + OBSERVATIONS
        + " and f.person_id is null and c.grouping_version<=%s order by c.id",
        (GROUPING_ALGORITHM_VERSION,),
    ).fetchall()
    for collection, generation, revision in collections:
        if not remaining():
            return
        groups = Groups(db, collection, include_named)
        while remaining():
            rows = db.execute(
                """select f.asset_id,f.id,f.category,f.model,f.embedding,
                          f.appearance_model,f.appearance_embedding,
                          array(select person_id from face_rejections where face_id=f.id),
                          array(select person_id from face_observations other
                                where other.asset_id=f.asset_id and other.person_id is not null),
                          not exists (select 1 from face_observations other
                                      where other.asset_id=f.asset_id and other.category=f.category
                                        and other.id<>f.id) """
                + OBSERVATIONS
                + """ and f.collection_id=%s and f.person_id is null
                      order by f.created_at,f.asset_id,f.id limit %s""",
                (collection, batch),
            ).fetchall()
            if not rows:
                break
            decisions, changed = groups.assign(rows)
            refresh, offers = rescore(
                db, collection, GROUPING_ALGORITHM_VERSION, changed, []
            )
            with db.transaction():
                # A rename, manual correction or trash can invalidate the examples.
                # Discard the entire stale plan and reload on a later pass.
                if lock_collection(db, collection) != (generation, revision):
                    break
                store_suggestions(db, collection, refresh, offers)
                for face, category, person, name, version in decisions:
                    if name is not None:
                        db.execute(
                            """insert into face_people(collection_id,id,name,category,placeholder,grouping_version)
                               values (%s,%s,%s,%s,true,%s)""",
                            (collection, person, name, category, version),
                        )
                    db.execute("delete from face_candidates where face_id=%s", (face,))
                    db.execute(
                        """update face_observations
                           set person_id=%s,suggested_person_id=null,revision=revision+1
                           where collection_id=%s and id=%s and person_id is null""",
                        (person, collection, face),
                    )
                db.execute(
                    "update memory_collections set face_revision=face_revision+1 where id=%s",
                    (collection,),
                )
                revision += 1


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
    with db.cursor() as cursor:
        cursor.executemany(
            """update face_observations
               set person_id=%s,revision=revision+1,matched_revision=-(revision+1)
               where collection_id=%s and person_id=%s""",
            moves,
        )
    db.execute(
        "delete from face_people where collection_id=%s and placeholder and id=any(%s)",
        (collection, [source for _, _, source in moves]),
    )
