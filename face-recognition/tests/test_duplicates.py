"""Regression cases for duplicate pet boxes and the historical upgrade."""

import os
import unittest
from unittest.mock import patch

import numpy as np

from duplicates import deduplicate, deduplicate_new
from queue_store import pending, publish
from subjects import Observation
import test_queue


def dog(box, similarity=1.0, category="dog"):
    vector = np.zeros(384, dtype=np.float32)
    vector[:2] = (similarity, np.sqrt(1 - similarity**2))
    return Observation(box, category, appearance=vector)


# Synthetic overlapping crops with containment ~0.80, IoU ~0.35 and
# cosine similarity ~0.861, as in the reported double detection.
def crops():
    return dog((0.10, 0.20, 0.52, 0.50)), dog((0.38, 0.24, 0.30, 0.42), 0.861)


class DuplicateTest(unittest.TestCase):
    def test_keep_one_whole_animal_in_either_order(self):
        whole, part = crops()
        for items in ([whole, part], [part, whole], [whole, whole]):
            with self.subTest():
                kept = deduplicate_new(items)
                self.assertEqual(len(kept), 1)
                self.assertIs(kept[0], whole)

    def test_keep_distinct_or_uncertain_detections(self):
        whole, part = crops()
        for other in [
            dog((0.65, 0.20, 0.30, 0.42)),
            dog((0.36, 0.20, 0.52, 0.50)),
            dog(part.box, 0.70),
            dog(part.box, category="cat"),
            Observation(part.box, "dog"),
            Observation(part.box, "person", appearance=whole.appearance),
        ]:
            self.assertEqual(len(deduplicate_new([whole, other])), 2)
        # A single large box could cover two real dogs.
        self.assertEqual(
            len(deduplicate_new([whole, part, dog((0.05, 0.24, 0.30, 0.42))])), 3
        )


@unittest.skipUnless(os.getenv("TEST_FACE_DSN"), "Requires isolated test database")
class HistoricalDuplicateTest(unittest.TestCase):
    def setUp(self):
        test_queue.QueueTest.setUp(self)
        job = pending(self.db, self.cutoff, 1)[0]
        # Bypass the new encoder filter to reproduce the old worker's output.
        publish(self.db, job, list(crops()))
        self.db.execute("""
            insert into face_people(collection_id,id,name,category,placeholder,grouping_version)
                values (2,'large','Large','dog',true,2),(2,'small','Small','dog',true,2);
            update face_observations set revision=1,
                person_id=case when w>0.4 then 'large' else 'small' end
        """)

    def test_upgrade_keeps_one_group_and_invalidates_stale_cursors_once(self):
        for _ in range(2):
            self.assertTrue(deduplicate(self.db, 2, 1, lambda: True))
            self.assertEqual(
                self.db.execute("select id from face_people").fetchall(), [("large",)]
            )
            self.assertEqual(
                self.db.execute("select person_id from face_observations").fetchall(),
                [("large",)],
            )
            self.assertEqual(
                self.db.execute(
                    "select face_revision from memory_collections where id=2"
                ).fetchone(),
                (2,),
            )

    def test_protected_records_and_inactive_assets_survive(self):
        for change in [
            "update face_people set placeholder=false where id='large'",
            "update face_observations set matched_revision=0 where person_id='small'",
            "update face_observations set appearance_model='legacy' where person_id='small'",
            "update memory_assets set face_revision=3",
            "insert into face_rejections select id,'large' from face_observations where person_id='small'",
            "insert into animal_group_rejections values(2,'small','large')",
            "insert into animal_group_suggestions values(2,'large','small',0.85)",
        ]:
            with self.subTest(change=change), self.db.transaction(force_rollback=True):
                self.db.execute(change)
                deduplicate(self.db, 2, 1, lambda: True)
                self.assertEqual(
                    self.db.execute(
                        "select count(*) from face_observations"
                    ).fetchone(),
                    (2,),
                )

    def test_stale_plan_or_cutoff_cannot_remove_observations(self):
        self.assertFalse(deduplicate(self.db, 2, 1, lambda: False))
        with patch("duplicates.lock_collection", return_value=(0, 999)):
            self.assertFalse(deduplicate(self.db, 2, 1, lambda: True))
        self.assertEqual(
            self.db.execute("select count(*) from face_observations").fetchone(), (2,)
        )

    def test_unassigned_duplicate_can_be_suppressed_before_grouping(self):
        self.db.execute("""
            update face_observations set person_id=null,revision=0;
            delete from face_people
        """)
        self.assertTrue(deduplicate(self.db, 2, 10, lambda: True))
        self.assertEqual(
            self.db.execute("select count(*) from face_observations").fetchone(), (1,)
        )

    def test_preserve_existing_multi_photo_membership(self):
        publish(self.db, pending(self.db, self.cutoff, 1)[0], [crops()[1]])
        self.db.execute("""
            update face_observations set person_id='small', revision=1 where asset_id='b'
        """)
        self.assertTrue(deduplicate(self.db, 2, 10, lambda: True))
        self.assertEqual(
            self.db.execute("select count(*) from face_observations").fetchone(), (3,)
        )
