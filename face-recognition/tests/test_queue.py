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

from queue_store import expire_vectors, pending, publish, rematch, save_match
from recognition import Match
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
        rematch(db, 10, lambda: True)
        self.assertEqual(
            db.execute("select count(*) from face_candidates").fetchone(), (0,)
        )
        self.assertEqual(
            db.execute(
                "select person_id,embedding,appearance_embedding from face_observations where asset_id='a'"
            ).fetchone(),
            ("p", *row),
        )

    def test_confirmed_examples_and_rejections(self):
        db = self.db
        a, b = pending(db, self.cutoff, 10)
        for job in (a, b, b):
            publish(db, job, self.faces)
        self.assertEqual(
            db.execute("select count(*) from face_observations").fetchone()[0], 2
        )
        db.execute("""
          insert into face_people(collection_id,id,name) values(2,'person','Name');
          update face_observations set person_id='person' where asset_id='a';
        """)
        rematch(db, 10, lambda: True)
        query = "select suggested_person_id from face_observations where asset_id='b'"
        self.assertEqual(db.execute(query).fetchone(), ("person",))
        db.execute("""
          insert into face_rejections select id,'person' from face_observations where asset_id='b';
          update memory_collections set face_revision=face_revision+1 where id=2;
        """)
        rematch(db, 10, lambda: True)
        self.assertEqual(db.execute(query).fetchone(), (None,))

    def test_candidates_preserve_conflicts_and_expire_atomically(self):
        db = self.db
        a, b = pending(db, self.cutoff, 10)
        target, other = np.eye(2, 128, dtype=np.float32)
        body, alternate = np.eye(2, 384, dtype=np.float32)
        publish(
            db,
            a,
            [
                Observation(self.box, face=target, appearance=alternate),
                Observation(self.box, face=other, appearance=body),
            ],
        )
        publish(db, b, [Observation(self.box, face=target, appearance=body)])
        db.execute("""
            insert into face_people(collection_id,id,name)
            values (2,'a','Ada'),(2,'b','Bo');
            update face_observations set person_id=case
                when id=(select min(id) from face_observations where asset_id='a') then 'a'
                else 'b' end where asset_id='a';
        """)
        rematch(db, 1, lambda: True)
        face, version, top = db.execute("""
            select id, revision,suggested_person_id from face_observations where asset_id='b'
        """).fetchone()
        self.assertIsNone(top)
        query = (
            "select person_id,level from active_face_candidates order by position_index"
        )
        self.assertCountEqual(
            db.execute(query).fetchall(), [("a", "UNCERTAIN"), ("b", "UNCERTAIN")]
        )
        with db.transaction(), db.cursor() as cursor:
            save_match(cursor, 2, 99, face, version - 1, "person", Match("UNKNOWN"))
        self.assertEqual(len(db.execute(query).fetchall()), 2)
        db.execute("insert into face_rejections values (%s,'a')", (face,))
        db.execute(
            "update memory_collections set face_revision=face_revision+1 where id=2"
        )
        rematch(db, 1, lambda: True)
        self.assertEqual(db.execute(query).fetchall(), [("b", "UNCERTAIN")])
        db.execute("update face_observations set created_at=now()-interval '31 days'")
        expire_vectors(db)
        self.assertEqual(db.execute(query).fetchall(), [])
        self.assertEqual(
            db.execute("select count(*) from face_candidates").fetchone(), (0,)
        )
        self.assertEqual(
            db.execute("select count(*) from face_rejections").fetchone(), (0,)
        )

    def test_legacy_examples_do_not_participate_in_expanded_matching(self):
        db = self.db
        for job in pending(db, self.cutoff, 10):
            publish(db, job, self.faces)
        db.execute("""
            insert into face_people(collection_id,id,name) values(2,'p','Person');
            update face_observations set person_id='p' where asset_id='a';
            update face_scans set expanded_consent=false where asset_id='a';
        """)
        rematch(db, 1, lambda: True)
        self.assertEqual(
            db.execute("select count(*) from face_candidates").fetchone(), (0,)
        )

    def test_legacy_selection_skipped_even_if_queued_during_upgrade(self):
        a, b = pending(self.db, self.cutoff, 10)
        self.db.execute(
            "update face_scans set expanded_consent=default where asset_id='a'"
        )
        self.assertEqual(pending(self.db, self.cutoff, 10), [b])
        publish(self.db, a, self.faces)
        self.assertEqual(
            self.db.execute("select count(*) from face_observations").fetchone(), (0,)
        )

    def test_appearance_requires_same_category_and_another_photo(self):
        db = self.db
        a, b = pending(db, self.cutoff, 10)
        dog = Observation(self.box, "dog", appearance=self.appearance)
        publish(db, a, [dog, dog])
        publish(
            db,
            b,
            [
                dog,
                Observation(self.box, "cat", appearance=self.appearance),
                Observation(self.box, appearance=self.appearance),
            ],
        )
        db.execute("""
            insert into face_people(collection_id,id,name,category) values(2,'dog1','Pip','dog');
            update face_observations set person_id='dog1' where id=(
                select min(id) from face_observations where asset_id='a');
        """)
        rematch(db, 10, lambda: True)
        self.assertEqual(
            db.execute("""
            select asset_id,category,suggested_person_id from face_observations
            where suggested_person_id is not null""").fetchall(),
            [("b", "dog", "dog1")],
        )
        db.execute("update face_observations set created_at=now()-interval '31 days'")
        expire_vectors(db)
        self.assertEqual(
            db.execute("""
            select count(*),count(appearance_embedding),count(suggested_person_id)
            from face_observations""").fetchone(),
            (5, 1, 0),
        )

    def test_old_unconfirmed_face_only_observation_expires_completely(self):
        db = self.db
        for job in pending(db, self.cutoff, 10):
            publish(db, job, self.faces)
        db.execute("update face_scans set expanded_consent=false where asset_id='a'")
        db.execute("update face_observations set created_at=now()-interval '31 days'")
        expire_vectors(db)
        self.assertEqual(
            db.execute("select asset_id,embedding from face_observations").fetchall(),
            [("b", None)],
        )

    def test_incompatible_appearance_model_ignored(self):
        db = self.db
        for job in pending(db, self.cutoff, 10):
            publish(db, job, [Observation(self.box, appearance=self.appearance)])
        db.execute("""
            insert into face_people(collection_id,id,name) values(2,'p','Name');
            update face_observations set person_id='p',appearance_model='other' where asset_id='a';
        """)
        rematch(db, 10, lambda: True)
        self.assertEqual(
            db.execute(
                "select count(suggested_person_id) from face_observations"
            ).fetchone(),
            (0,),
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

    def test_revoked_second_item_is_never_fetched(self):
        def exclude_other(*args):
            self.db.execute(
                "update face_scans set status='EXCLUDED' where asset_id='b'"
            )
            return b"preview"

        with (
            patch("worker.Encoder") as encoder,
            patch("worker.storage"),
            patch("worker.read_preview", side_effect=exclude_other) as read,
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
            update face_scans set queued_at='2026-12-17 13:00+00'
                where asset_id='c';
        """)
        for day, hour, expected in [
            (17, 13, ["b"]),
            (18, 2, ["b", "c"]),
            (18, 3, ["a", "b", "c"]),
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
