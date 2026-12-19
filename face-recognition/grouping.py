"""Group previously unassigned detections, including ones from earlier runs."""

from collections import defaultdict, deque
from uuid import uuid4

from animal_groups import merge_batches
from queue_store import ACTIVE_IMAGE, SOURCES, lock_collection, vectors
from recognition import identify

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
        self.names = {
            name
            for (name,) in db.execute(
                "select name from face_people where collection_id=%s", (collection,)
            )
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

    def assign(self, rows):
        decisions = []
        used = defaultdict(set)
        for asset, face, category, *data, rejected, present in rows:
            facial, visual = vectors(*data)
            examples = self.examples[category]
            used[asset].update(present)
            references = [
                (person, f, a)
                for person, samples in examples.items()
                if person not in used[asset]
                for f, a in samples
            ]
            person = identify(facial, visual, references, rejected).suggestion
            name = None
            if person is None:
                person = str(uuid4())
                name = self.placeholder(category)
            used[asset].add(person)
            # Make each new group usable immediately, even within the first batch.
            if facial is not None or visual is not None:
                examples[person].append((facial, visual))
            decisions.append((face, category, person, name))
        return decisions


def group_observations(db, batch, remaining, include_named):
    collections = db.execute(
        "select distinct c.id,c.face_generation,c.face_revision "
        + OBSERVATIONS
        + " and f.person_id is null order by c.id",
        (),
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
                                where other.asset_id=f.asset_id and other.person_id is not null) """
                + OBSERVATIONS
                + """ and f.collection_id=%s and f.person_id is null
                      order by f.created_at,f.asset_id,f.id limit %s""",
                (collection, batch),
            ).fetchall()
            if not rows:
                break
            decisions = groups.assign(rows)
            with db.transaction():
                # A rename, manual correction or trash can invalidate the examples.
                # Discard the entire stale plan and reload on a later pass.
                if lock_collection(db, collection) != (generation, revision):
                    break
                for face, category, person, name in decisions:
                    if name is not None:
                        db.execute(
                            """insert into face_people(collection_id,id,name,category,placeholder)
                               values (%s,%s,%s,%s,true)""",
                            (collection, person, name, category),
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
    collections = db.execute("""
        select c.id,c.face_generation,c.face_revision
        from memory_collections c where exists (
            select 1 from face_people p where p.collection_id=c.id
              and p.placeholder and p.category<>'person'
            group by p.category having count(*)>1
        ) order by c.id
    """).fetchall()
    for collection, generation, revision in collections:
        if not remaining():
            return
        for moves in merge_batches(db, collection, batch, remaining):
            with db.transaction():
                if lock_collection(db, collection) != (generation, revision):
                    break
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
                db.execute(
                    "update memory_collections set face_revision=face_revision+1 where id=%s",
                    (collection,),
                )
                revision += 1
