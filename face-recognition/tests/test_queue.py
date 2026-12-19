"""Run inside the worker image against a disposable PostgreSQL instance."""

from datetime import datetime, timezone
import os
from pathlib import Path
import unittest
from unittest.mock import patch
import uuid

import numpy as np
import psycopg
from psycopg import sql

from grouping import group_observations, reconcile_animals
from queue_store import discover, expire_vectors, pending, publish
from subjects import Observation
from worker import run


@unittest.skipUnless(os.getenv("TEST_FACE_DSN"), "Requires isolated test database")
class QueueTest(unittest.TestCase):
    def setUp(self):
        db = self.db = psycopg.connect(os.environ["TEST_FACE_DSN"], autocommit=True)
        self.addCleanup(db.close)
        schema = sql.Identifier("test_" + uuid.uuid4().hex)
        db.execute(sql.SQL("create schema {}").format(schema))
        self.addCleanup(db.execute, sql.SQL("drop schema {} cascade").format(schema))
        db.execute(sql.SQL("set search_path to {}").format(schema))
        migrations = Path(
            os.getenv("TEST_MIGRATIONS", "../backend/src/main/resources/db/migration")
        )
        for file in sorted(
            migrations.glob("V*.sql"), key=lambda f: int(f.name[1:].split("_")[0])
        ):
            db.execute(file.read_text(encoding="utf-8"))
        db.execute("""
            insert into memory_collections(id,name,created_by_email,is_global,face_enabled)
              values(2,'Test','owner@example.invalid',false,true);
            insert into memories(id,collection_id,title,content,created_by_role)
              values(1,2,'Test','Test','OWNER');
            insert into memory_assets(id,memory_id,object_key,original_filename,content_type,
                                      expected_size_bytes,status,preview_status,preview_medium_object_key)
              select n,1,n,n,'image/jpeg',10,'READY','READY',n||'.preview-1280.webp'
              from (values('a'),('b'),('c')) names(n);
            insert into face_scans(collection_id,asset_id,revision,status,queued_at,expanded_consent)
              select 2,id,0,'QUEUED',now()-interval '1 day',true from memory_assets;
            update face_scans set queued_at=now()+interval '1 day' where asset_id='c';
        """)
        self.cutoff = db.execute("select now()").fetchone()[0]
        self.box = (0.1, 0.1, 0.5, 0.5)
        self.vector = np.eye(1, 128, dtype=np.float32)[0]
        self.appearance = np.eye(1, 384, dtype=np.float32)[0]
        self.faces = [Observation(self.box, face=self.vector)]

    def test_discovery_and_grouping_without_any_user_selection(self):
        db = self.db
        db.execute("""
            delete from face_scans;
            update memory_collections set face_enabled=false;
            update memory_assets set content_type='video/mp4' where id='c';
        """)
        with (
            patch("worker.Encoder") as encoder,
            patch("worker.storage"),
            patch("worker.read_preview", return_value=b"preview") as read,
        ):
            encoder.return_value.encode.return_value = self.faces
            self.assertEqual(run(db, self.cutoff, 1, 1, lambda: True, True), 0)
            self.assertEqual(read.call_count, 2)
            self.assertEqual(run(db, self.cutoff, 1, 1, lambda: True, True), 0)
            self.assertEqual(read.call_count, 2)
        self.assertEqual(
            db.execute("""
            select p.name,p.placeholder,count(*) from face_people p
            join face_observations f on p.id=f.person_id group by p.id
        """).fetchall(),
            [("Людина 1", True, 2)],
        )

    def test_vector_storage_and_legacy_rows(self):
        db = self.db
        a, b = pending(db, self.cutoff, 10)
        subject = Observation(self.box, face=self.vector, appearance=self.appearance)
        for job in (a, b):
            publish(db, job, [subject])
        row = db.execute("""
            select embedding,appearance_embedding from face_observations where asset_id='a'
        """).fetchone()
        self.assertEqual(
            row,
            (
                self.vector.astype("<f4").tobytes(),
                self.appearance.astype("<f4").tobytes(),
            ),
        )
        # Even bytes that would match perfectly are ineligible under the old IDs.
        db.execute("""
            insert into face_people(collection_id,id,name) values(2,'p','Name');
            update face_observations set person_id='p',
                model='yunet-2023mar-sface-2021dec-v1',
                appearance_model='dinov2-small-int8-224-v1' where asset_id='a';
        """)
        group_observations(db, 10, lambda: True, True)
        self.assertEqual(
            db.execute("select count(*) from face_candidates").fetchone(), (0,)
        )
        self.assertEqual(
            db.execute(
                "select person_id,embedding,appearance_embedding from face_observations where asset_id='a'"
            ).fetchone(),
            ("p", *row),
        )

    def test_named_examples_and_rejections(self):
        db = self.db
        a, b = pending(db, self.cutoff, 10)
        for job in (a, b, b):
            publish(db, job, self.faces)
        db.execute("""
          insert into face_people(collection_id,id,name) values(2,'p','Name');
          update face_observations set person_id='p' where asset_id='a';
        """)
        group_observations(db, 10, lambda: True, True)
        self.assertEqual(
            db.execute(
                "select person_id from face_observations order by asset_id"
            ).fetchall(),
            [("p",), ("p",)],
        )
        db.execute("""
          insert into face_rejections select id,'p' from face_observations where asset_id='b';
          update face_observations set person_id=null where asset_id='b';
        """)
        group_observations(db, 10, lambda: True, True)
        self.assertEqual(
            db.execute(
                "select count(*) from face_observations where person_id<>'p'"
            ).fetchone(),
            (1,),
        )

    def test_animals_group_by_appearance_without_a_name_in_same_batch(self):
        db = self.db
        dog = Observation(self.box, "dog", appearance=self.appearance)
        cat = Observation(self.box, "cat", appearance=self.appearance)
        for job in pending(db, self.cutoff, 10):
            publish(db, job, [dog, cat])
        group_observations(db, 10, lambda: True, False)
        self.assertEqual(
            db.execute("""
            select p.name,p.placeholder,count(*) from face_people p join face_observations f
            on p.id=f.person_id group by p.id order by p.category
        """).fetchall(),
            [("Кіт 1", True, 2), ("Собака 1", True, 2)],
        )
        db.execute("""
            update face_people set name='Pip',placeholder=false where category='dog';
            update face_observations set created_at=now()-interval '31 days'
        """)
        expire_vectors(db)
        self.assertEqual(
            db.execute("""
            select count(person_id),count(appearance_embedding) from face_observations
            group by category order by category
        """).fetchall(),
            [(2, 0), (2, 2)],
        )

    def test_same_photo_and_indistinguishable_alternatives_stay_separate(self):
        db = self.db
        a, b = pending(db, self.cutoff, 10)
        dog = Observation(self.box, "dog", appearance=self.appearance)
        publish(db, a, [dog, dog])
        publish(db, b, [dog])
        group_observations(db, 1, lambda: True, True)
        reconcile_animals(db, 1, lambda: True)
        self.assertEqual(
            db.execute("""
            select count(distinct person_id) from face_observations
        """).fetchone(),
            (3,),
        )

    def seed_animal_groups(self, *angles):
        """Recreate separate automatic assignments made by an earlier pass."""
        db = self.db
        if len(angles) == 3:
            db.execute("update face_scans set queued_at=now()-interval '1 day'")
        for job, angle in zip(
            pending(db, self.cutoff, 10), np.radians(angles), strict=True
        ):
            vector = self.appearance.copy()
            vector[:2] = (np.cos(angle), np.sin(angle))
            publish(db, job, [Observation(self.box, "dog", appearance=vector)])
        db.execute("""
            insert into face_people(collection_id,id,name,category,placeholder)
                select collection_id,asset_id,asset_id,category,true from face_observations;
            update face_observations set person_id=asset_id,revision=1
        """)

    def test_empty_queue_reconciles_close_dogs_once_without_rescanning(self):
        db = self.db
        # B matches A at 0.99 and C at 0.94. A and C score only 0.88.
        self.seed_animal_groups(-8, 0, 20)
        with patch("worker.Encoder") as encoder:
            for _ in range(2):
                self.assertEqual(run(db, self.cutoff, 1, 1, lambda: True, True), 0)
                a, b, c = db.execute("""
                    select person_id,revision from face_observations order by asset_id
                """).fetchall()
                self.assertEqual(a[0], b[0])
                self.assertNotEqual(b[0], c[0])
                self.assertCountEqual([a[1], b[1]], [1, 2])
                self.assertEqual(c, ("c", 1))
                self.assertEqual(
                    db.execute("select count(*) from face_people").fetchone(), (2,)
                )
                self.assertEqual(
                    db.execute(
                        "select face_revision from memory_collections where id=2"
                    ).fetchone(),
                    (4,),
                )
            encoder.assert_not_called()

    def test_new_dog_joins_near_duplicate_despite_close_runner_up(self):
        db = self.db
        self.seed_animal_groups(-8, 20)
        db.execute("update face_scans set queued_at=now()-interval '1 day'")
        with (
            patch("worker.Encoder") as encoder,
            patch("worker.storage"),
            patch("worker.read_preview", return_value=b"preview"),
        ):
            encoder.return_value.encode.return_value = [
                Observation(self.box, "dog", appearance=self.appearance)
            ]
            self.assertEqual(run(db, self.cutoff, 1, 1, lambda: True, True), 0)
            encoder.return_value.encode.assert_called_once()
        self.assertEqual(
            db.execute(
                "select person_id from face_observations order by asset_id"
            ).fetchall(),
            [("a",), ("b",), ("a",)],
        )

    def test_reconciliation_respects_review_and_missing_evidence(self):
        db = self.db
        self.seed_animal_groups(0, 0)
        for change in [
            "update face_people set placeholder=false where id='a'",
            "update face_observations set revision=2 where asset_id='b'",
            "update face_observations set matched_revision=0 where asset_id='b'",
            "insert into face_rejections select id,'a' from face_observations where asset_id='b'",
            "update face_observations set appearance_model=null,appearance_embedding=null where asset_id='a'",
            "update face_observations set appearance_model='other' where asset_id='b'",
            "update memory_assets set face_revision=1 where id='a'",
            """update face_observations set person_id=null where asset_id='b';
               update face_people set category='cat' where id='b';
               update face_observations set category='cat',person_id='b' where asset_id='b'""",
        ]:
            with self.subTest(change=change), db.transaction(force_rollback=True):
                db.execute(change)
                reconcile_animals(db, 10, lambda: True)
                self.assertEqual(
                    db.execute(
                        "select person_id from face_observations order by asset_id"
                    ).fetchall(),
                    [("a",), ("b",)],
                )

    def test_reconciliation_discards_stale_plan_and_handles_small_batches(self):
        db = self.db
        self.seed_animal_groups(0, 0, 0)
        with patch("grouping.lock_collection", return_value=(0, 999)):
            reconcile_animals(db, 1, lambda: True)
        self.assertEqual(
            db.execute("select count(*) from face_people").fetchone(), (3,)
        )
        # A concurrent change interrupts the second batch. The first merged
        # group remains eligible and can absorb the third on the next run.
        with patch("grouping.lock_collection", side_effect=[(0, 3), (0, 999)]):
            reconcile_animals(db, 1, lambda: True)
        self.assertEqual(
            db.execute("select count(*) from face_people").fetchone(), (2,)
        )
        reconcile_animals(db, 1, lambda: True)
        self.assertEqual(
            db.execute("select count(*) from face_people").fetchone(), (1,)
        )

    def test_reconciliation_does_not_bridge_dissimilar_animals(self):
        # Adjacent pairs score 0.97, but the two endpoints score only 0.88.
        self.seed_animal_groups(-14, 0, 14)
        for _ in range(2):
            reconcile_animals(self.db, 1, lambda: True)
            a, _, c = self.db.execute(
                "select person_id from face_observations order by asset_id"
            ).fetchall()
            self.assertNotEqual(a, c)

    def test_grouping_resumes_and_preserves_user_edits_on_a_stale_snapshot(self):
        db = self.db
        for job in pending(db, self.cutoff, 10):
            publish(db, job, self.faces)
        with patch("grouping.lock_collection", return_value=(0, 999)):
            group_observations(db, 10, lambda: True, True)
        self.assertEqual(
            db.execute("select count(*) from face_people").fetchone(), (0,)
        )
        db.execute("""
            insert into face_people(collection_id,id,name) values(2,'p','Людина 1');
            update face_observations set person_id='p' where asset_id='a';
            update face_observations set embedding=null where asset_id='b';
        """)
        group_observations(db, 10, lambda: True, True)
        self.assertEqual(
            db.execute("""
            select p.name,p.placeholder from face_observations f join face_people p
            on p.id=f.person_id order by asset_id
        """).fetchall(),
            [("Людина 1", False), ("Людина 2", True)],
        )

    def test_family_and_private_groups_are_independent_and_old_opt_outs_do_not_gate(
        self,
    ):
        db = self.db
        db.execute("""
            insert into memories(id,collection_id,title,content,created_by_role)
                values(2,1,'Family','Test','OWNER');
            update memory_assets set memory_id=2 where id='b';
            delete from face_scans where asset_id='b';
            update face_scans set status='EXCLUDED',expanded_consent=false where asset_id='a';
            update memory_assets set preview_status='PENDING' where id='c';
            delete from face_scans where asset_id='c';
        """)
        discover(db, self.cutoff)
        jobs = pending(db, self.cutoff, 10)
        self.assertEqual([job[2] for job in jobs], ["a", "b"])
        dog = Observation(self.box, "dog", appearance=self.appearance)
        for job in jobs:
            publish(db, job, [*self.faces, dog])
        group_observations(db, 10, lambda: True, True)
        reconcile_animals(db, 10, lambda: True)
        self.assertEqual(
            db.execute("""
            select category,count(distinct collection_id),count(distinct person_id)
            from face_observations group by category order by category
        """).fetchall(),
            [("dog", 2, 2), ("person", 2, 2)],
        )
        db.execute("update memory_assets set preview_status='READY' where id='c'")
        db.execute("update memories set deleted_at=now() where id=1")
        discover(db, self.cutoff)
        self.assertEqual(pending(db, self.cutoff, 10), [])
        db.execute("update memories set deleted_at=null where id=1")
        discover(db, self.cutoff)
        self.assertEqual([job[2] for job in pending(db, self.cutoff, 10)], ["c"])

    def test_incompatible_appearance_model_ignored(self):
        db = self.db
        for job in pending(db, self.cutoff, 10):
            publish(db, job, [Observation(self.box, appearance=self.appearance)])
        db.execute("""
            insert into face_people(collection_id,id,name) values(2,'p','Name');
            update face_observations set person_id='p',appearance_model='other' where asset_id='a';
        """)
        group_observations(db, 10, lambda: True, True)
        self.assertEqual(
            db.execute(
                "select count(*) from face_observations where asset_id='b' and person_id='p'"
            ).fetchone(),
            (0,),
        )

    def test_discovery_repairs_stale_pending_jobs_and_retries_old_failures(self):
        db = self.db
        db.execute("""
            update memory_assets set face_revision=2 where id='a';
            update face_scans set attempts=3,status='FAILED',
                last_attempt_at=now()-interval '2 days' where asset_id='b';
        """)
        discover(db, self.cutoff)
        a, b = pending(db, self.cutoff, 10)
        self.assertEqual(a[2:4], ("a", 2))
        publish(db, b, [])
        discover(db, self.cutoff)
        self.assertEqual(pending(db, self.cutoff, 10), [a])

    def test_legacy_done_scan_keeps_its_face_and_gains_animals_once(self):
        db = self.db
        a, b = pending(db, self.cutoff, 10)
        publish(db, a, self.faces)
        publish(db, b, [])
        db.execute("""
            insert into face_people(collection_id,id,name) values(2,'p','Name');
            update face_observations set person_id='p';
            update face_scans set expanded_consent=false,needs_expansion=true,
                last_attempt_at=null where asset_id='a';
        """)
        (upgrade,) = pending(db, self.cutoff, 10)
        publish(db, upgrade, None)
        self.assertEqual(
            db.execute(
                "select status, needs_expansion from face_scans where asset_id='a'"
            ).fetchone(),
            ("DONE", True),
        )
        db.execute("update face_scans set last_attempt_at=null")
        dog = Observation(self.box, "dog", appearance=self.appearance)
        publish(db, upgrade, [*self.faces, dog])
        publish(db, upgrade, [*self.faces, dog])
        self.assertEqual(pending(db, self.cutoff, 10), [])
        self.assertEqual(
            db.execute(
                "select category,person_id from face_observations order by category"
            ).fetchall(),
            [("dog", None), ("person", "p")],
        )

    def test_stale_results_discarded(self):
        db = self.db
        a, b = pending(db, self.cutoff, 10)
        db.execute("update memory_assets set face_revision=1 where id='a'")
        publish(db, a, self.faces)
        db.execute("update memory_collections set face_generation=1 where id=2")
        publish(db, b, self.faces)
        db.execute("update memories set deleted_at=now()")
        self.assertEqual(pending(db, self.cutoff, 10), [])
        self.assertEqual(
            db.execute("select count(*) from face_observations").fetchone()[0], 0
        )

    def test_removed_second_item_is_never_fetched(self):
        def remove_other(*args):
            self.db.execute("delete from face_scans where asset_id='b'")
            return b"preview"

        with (
            patch("worker.Encoder") as encoder,
            patch("worker.storage"),
            patch("worker.read_preview", side_effect=remove_other) as read,
        ):
            encoder.return_value.encode.return_value = self.faces
            self.assertEqual(run(self.db, self.cutoff, 10, 1, lambda: True, False), 0)
            read.assert_called_once()
            self.assertEqual(read.call_args.args[1], "a.preview-1280.webp")
            encoder.return_value.encode.assert_called_once()

    def test_manual_runs_include_new_work_but_share_the_nightly_retry_limit(self):
        self.db.execute("""
            update face_scans set queued_at='2026-12-17 12:00+00';
            update face_scans set last_attempt_at='2026-12-17 12:30+00'
                where asset_id='a';
            update face_scans set queued_at='2026-12-17 13:01+00'
                where asset_id='c';
        """)
        for day, hour, expected in [
            (17, 13, ["b"]),
            (18, 2, ["b", "c"]),
            (18, 3, ["b", "c", "a"]),
        ]:
            with self.subTest(day=day, hour=hour):
                start = datetime(2026, 12, day, hour, tzinfo=timezone.utc)
                self.assertEqual(
                    [row[2] for row in pending(self.db, start, 10)], expected
                )

    def test_concurrent_worker_skips_the_queue(self):
        with psycopg.connect(os.environ["TEST_FACE_DSN"]) as other:
            other.execute("select pg_advisory_lock(724927102189)")
            with (
                patch("worker.pending") as queue,
                patch("worker.expire_vectors") as expire,
            ):
                self.assertEqual(run(self.db, self.cutoff, 1, 1, lambda: True, True), 0)
                queue.assert_not_called()
                expire.assert_not_called()

    def test_bounded_retry_once_per_cutoff(self):
        with (
            patch("worker.Encoder"),
            patch("worker.storage"),
            patch("worker.read_preview", side_effect=OSError()),
        ):
            self.assertEqual(run(self.db, self.cutoff, 1, 1, lambda: True, False), 1)
        self.assertEqual(pending(self.db, self.cutoff, 10), [])
        self.assertEqual(
            self.db.execute("select sum(attempts) from face_scans").fetchone()[0], 2
        )
