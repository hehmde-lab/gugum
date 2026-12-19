import unittest
from unittest.mock import Mock, patch

import cv2
import numpy as np

from group_plan import Detection, candidates, people, remove_singletons
from human_matches import cluster, retry_match
from recognition import Encoder
from subjects import Observation


class HumanMatchesTest(unittest.TestCase):
    def test_face_overrides_conflicting_appearance_and_a_body_alone_only_suggests(self):
        a, b = np.eye(2)
        rows = [
            Detection("a", "a", "p", 1, False, False, [], True, True, a, a),
            Detection("b", "b", "q", 1, False, False, [], True, True, b, b),
            Detection("c", "c", None, 0, False, False, [], True, False, a, b),
            Detection("d", "d", None, 0, False, False, [], True, False, None, b),
        ]
        targets = {row.key: row.owner for row in rows}
        people(rows, targets, {"p", "q"}, True, lambda: True)
        self.assertEqual(targets["c"], "p")
        self.assertIsNone(targets["d"])
        self.assertCountEqual(
            candidates(rows, targets, set(), True, lambda: True)["d"], ["p", "q"]
        )

    def test_choices_exclude_internal_singletons_and_respect_named_flag(self):
        a, b = np.eye(2)
        rows = [
            Detection("a", "a", "private", 1, False, False, [], True, False, a, None),
            Detection("b", "b", "named", 1, False, False, [], True, True, a, None),
            Detection("c", "c", None, 0, False, False, [], True, False, a, b),
        ]
        targets = {row.key: row.owner for row in rows}
        remove_singletons(rows, targets)
        self.assertEqual(
            candidates(rows, targets, {"named"}, True, lambda: True)["c"], ["named"]
        )
        self.assertEqual(candidates(rows, targets, {"named"}, False, lambda: True), {})

    def test_neither_stage_can_join_people_in_one_photo_through_another_photo(self):
        vectors = np.array([[1, 0]] * 4, dtype=np.float32)
        for assets in (
            ["a", "a", "b", "c"],
            ["a", "b", "c", "a"],
            ["b", "a", "c", "a"],
        ):
            groups = cluster(vectors, assets, lambda: True)
            self.assertEqual(
                sorted(i for group in groups for i in group), list(range(4))
            )
            for group in groups:
                self.assertEqual(len(group), len({assets[i] for i in group}))
            self.assertEqual(len(groups), 2)

    def test_a_single_edge_cannot_bridge_two_established_groups(self):
        scores = np.array(
            [
                [1, 0.8, 0.56, 0.35],
                [0.8, 1, 0.35, 0.35],
                [0.56, 0.35, 1, 0.8],
                [0.35, 0.35, 0.8, 1],
            ]
        )
        vectors = np.linalg.cholesky(scores)
        groups = cluster(vectors, list("abcd"), lambda: True)
        self.assertCountEqual([sorted(g) for g in groups], [[0, 1], [2, 3]])
        scores[1, 3] = scores[3, 1] = 0.51
        groups = cluster(np.linalg.cholesky(scores), list("abcd"), lambda: True)
        self.assertEqual(len(groups), 1)

    def test_retry_needs_face_support_and_clear_lead(self):
        a, b = np.eye(2)
        self.assertIsNone(retry_match(a, b, [("x", b, b)]))
        self.assertIsNone(retry_match(a, b, [("x", a, b), ("y", a, b)]))
        self.assertEqual(retry_match(a, b, [("x", a, b), ("y", b, b)]), "x")

    def test_retry_only_after_no_faces_and_resets_threshold(self):
        encoder = Encoder.__new__(Encoder)
        encoder.detector = Mock()
        encoder.subjects = Mock()
        data = cv2.imencode(".webp", np.zeros((128, 128, 3), np.uint8))[1].tobytes()
        a, b = Observation((0, 0, 0.5, 0.5)), Observation((0.5, 0.5, 0.5, 0.5))
        with patch.object(
            encoder, "faces", side_effect=[[a, b], [], [a, b], [], [a]]
        ) as detect:
            encoder.encode(data)
            self.assertEqual(detect.call_count, 1)
            self.assertEqual(encoder.subjects.encode.call_args.args[1], [a, b])
            encoder.encode(data)
            self.assertEqual(encoder.subjects.encode.call_args.args[1], [])
            encoder.encode(data)
            self.assertTrue(encoder.subjects.encode.call_args.args[1][0].fallback)
        encoder.detector.setScoreThreshold.assert_called_with(0.9)
