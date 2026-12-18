import io
import os
from pathlib import Path
import unittest
from unittest.mock import Mock, patch

import numpy as np

from queue_store import APPEARANCE_FORMAT, FACE_FORMAT, vectors
from recognition import Encoder, MAX_BYTES, Match, identify
from subjects import Observation, associate, decode
from worker import main, read_preview


class RecognitionTest(unittest.TestCase):
    def test_strong_agreement_and_no_weak_or_rejected_candidates(self):
        target, other = np.eye(2)
        strong = ("a", target, target)
        weak = ("b", other, np.array([0.7, 0.714]))
        for face, appearance in [(target, target), (target, None), (None, target)]:
            self.assertEqual(
                identify(face, appearance, [strong, strong, weak], []),
                Match("STRONG", ("a",)),
            )
            self.assertEqual(
                identify(face, appearance, [strong, weak], ["a"]), Match("UNKNOWN")
            )
        for examples in ([], [weak]):
            self.assertEqual(identify(target, target, examples, []), Match("UNKNOWN"))

    def test_conflicting_models_are_reviewed_without_automatic_winner(self):
        target, other = np.eye(2)
        refs = [("a", other, target), ("b", target, other)]
        conflict = identify(target, target, refs, [])
        self.assertEqual(conflict, Match("UNCERTAIN", ("b", "a")))
        self.assertIsNone(conflict.suggestion)
        self.assertEqual(
            identify(target, target, refs, ["b"]), Match("UNCERTAIN", ("a",))
        )
        self.assertEqual(identify(target, target, refs, ["b", "a"]), Match("UNKNOWN"))
        self.assertEqual(
            identify(target, target, refs[:1], []), Match("UNCERTAIN", ("a",))
        )
        self.assertEqual(
            identify(target, target, [("a", None, target)], []), Match("STRONG", ("a",))
        )

    def test_close_appearances_keep_alternatives_without_promoting_a_runner_up(self):
        target = np.array([1, 0])
        refs = [("a", None, target), ("b", None, np.array([0.95, 0.312]))]
        self.assertEqual(
            identify(None, target, refs, []), Match("UNCERTAIN", ("a", "b"))
        )
        self.assertEqual(
            identify(None, target, refs, ["a"]), Match("UNCERTAIN", ("b",))
        )
        refs[1] = ("b", None, np.array([0.81, 0.586]))
        self.assertEqual(identify(None, target, refs, ["a"]), Match("UNKNOWN"))

    def test_ties_are_stable_bounded_and_include_each_model_lead(self):
        target, other = np.eye(2)
        refs = [(p, target, other) for p in ("c", "a", "a", "b")] + [
            ("z", other, target)
        ]
        for examples in (refs, refs[::-1]):
            self.assertEqual(
                identify(target, target, examples, []),
                Match("UNCERTAIN", ("a", "z", "b")),
            )

    def test_associate_body_once_without_guessing_among_faces(self):
        face = Observation((0.25, 0.1, 0.2, 0.2), face=np.ones(2))
        body = (0.1, 0.05, 0.5, 0.9)
        animal = (0.4, 0.4, 0.4, 0.4)
        detections = [("person", body), ("dog", animal)]
        pairs = list(associate([face], detections))
        self.assertEqual(pairs, [(face, body), (Observation(animal, "dog"), animal)])
        self.assertEqual(list(associate([face, face], detections)), pairs[1:])
        self.assertEqual(
            list(associate([], [detections[0]])), [(Observation(body), body)]
        )

    def test_decode_keeps_people_and_animals_but_ignores_unrelated_objects(self):
        scores = np.zeros((52 * 52, 80), dtype=np.float32)
        offsets = np.zeros((52 * 52, 32), dtype=np.float32)
        for row, category in enumerate([0, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]):
            scores[(10 + row // 4 * 12) * 52 + 8 + row % 4 * 12, category] = 0.9
        detections = decode([scores, offsets], (48, 48), (320, 320))
        self.assertCountEqual(
            [name for name, _ in detections],
            [
                "person",
                "bird",
                "cat",
                "dog",
                "horse",
                "sheep",
                "cow",
                "elephant",
                "bear",
                "zebra",
                "giraffe",
            ],
        )
        for _, (x, y, w, h) in detections:
            self.assertTrue(0 <= x < x + w <= 1 and 0 <= y < y + h <= 1)

    def test_vector_read_checks_each_model_and_ignores_malformed_data(self):
        face = np.eye(1, 128, dtype="<f4")[0]
        body = np.eye(1, 384, dtype="<f4")[0]
        for bad in (
            b"",
            b"short",
            body.tobytes(),
            bytes(512),
            np.full(128, np.nan, dtype="<f4").tobytes(),
        ):
            facial, visual = vectors(
                FACE_FORMAT, bad, APPEARANCE_FORMAT, body.tobytes()
            )
            self.assertIsNone(facial)
            np.testing.assert_array_equal(visual, body)
        facial, visual = vectors(FACE_FORMAT, face.tobytes(), "legacy", body.tobytes())
        np.testing.assert_array_equal(facial, face)
        self.assertIsNone(visual)

    @patch.dict(
        os.environ,
        {"POSTGRES_URL": "db", "POSTGRES_USERNAME": "app", "POSTGRES_PASSWORD": "test"},
        clear=True,
    )
    def test_worker_starts_with_database_credentials_only(self):
        with (
            patch("worker.psycopg.connect") as connect,
            patch("worker.run", return_value=0) as run,
        ):
            db = connect.return_value.__enter__.return_value
            started_at = object()
            db.execute.return_value.fetchone.return_value = (started_at,)
            self.assertEqual(main(), 0)
            connect.assert_called_once()
            db.execute.assert_called_once_with("select now()")
            run.assert_called_once()
            self.assertIs(run.call_args.args[1], started_at)

    @patch.dict(os.environ, {"SILO_BUCKET": "test"})
    def test_preview_only_and_bounded(self):
        client = Mock()
        with self.assertRaises(ValueError):
            read_preview(client, "original")
        client.get_object.assert_not_called()
        body = io.BytesIO()
        client.get_object.return_value = {"ContentLength": MAX_BYTES + 1, "Body": body}
        with self.assertRaises(ValueError):
            read_preview(client, "a.preview-1280.webp")
        self.assertTrue(body.closed)

    @unittest.skipUnless(Path("models/yunet.onnx").exists(), "Run inside worker image")
    def test_offline_models_load_and_skip_blank_preview(self):
        import cv2

        encoder = Encoder()
        blank = np.zeros((480, 640, 3), dtype=np.uint8)
        _, buf = cv2.imencode(".webp", blank)
        self.assertEqual(encoder.encode(buf.tobytes()), [])
        with self.assertRaises(ValueError):
            encoder.encode(b"malformed")
