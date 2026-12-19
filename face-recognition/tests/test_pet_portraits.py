import unittest
from unittest.mock import Mock

import numpy as np

from pet_portraits import MODEL, decode_portrait
from subjects import MAX_SUBJECTS, Observation, SubjectEncoder, pet_hint


class PetPortraitTest(unittest.TestCase):
    def test_corroboration_requires_clear_species_across_nanodet_scales(self):
        scores = np.zeros((2, 80), dtype=np.float32)
        other = scores.copy()
        outputs = [scores, None, other, None]
        scores[0, 15] = 0.14
        self.assertIsNone(pet_hint(outputs))
        scores[0, 15] = 0.20
        self.assertEqual(pet_hint(outputs), "cat")
        other[1, 16] = 0.20
        self.assertIsNone(pet_hint(outputs))
        other[1, 16] = 0.30
        self.assertEqual(pet_hint(outputs), "dog")

    def test_percentages_and_pixel_boxes_are_normalized(self):
        for category, scores in [("dog", [1, 99]), ("cat", [99, 1])]:
            boxes = np.array(
                [[80, 96, 192, 144, 90, *scores], [80, 96, 192, 144, 85, *scores]],
                dtype=np.float32,
            )
            label, box = decode_portrait(boxes)
            self.assertEqual(label, category)
            np.testing.assert_allclose(box, (0, 0.125, 176 / 192, 0.75))

    def test_small_weak_nonfinite_and_competing_detections_abstain(self):
        dog = [48, 96, 96, 144, 90, 1, 99]
        for predictions in [
            [[96, 96, 48, 80, 100, 1, 99]],
            [[96, 96, 180, 180, 80, 10, 90]],
            [[np.nan, 96, 180, 180, 99, 1, 99]],
            [dog, [144, 96, 96, 144, 80, 1, 99]],
            [dog, [48, 96, 96, 144, 80, 99, 1]],
        ]:
            self.assertIsNone(decode_portrait(np.array(predictions, dtype=np.float32)))

    def test_fallback_preserves_people_and_uses_existing_appearance_encoder(self):
        encoder = SubjectEncoder.__new__(SubjectEncoder)
        image = np.zeros((256, 384, 3), dtype=np.uint8)
        image[:, :, 2] = 255
        encoder.detect_with_hint = Mock(return_value=([], "dog"))
        encoder.pets = Mock()
        encoder.pets.run.return_value = [
            np.array([[[96, 96, 192, 192, 98, 1, 99]]], dtype=np.float32)
        ]
        encoder.describe = Mock(return_value=np.ones(384))
        face = Observation((0.4, 0, 0.2, 0.2), face=np.ones(128))
        person, pet = encoder.encode(image, [face])
        self.assertIs(person, face)
        tensor = encoder.pets.run.call_args.args[1]["input"]
        self.assertEqual(tensor.shape, (1, 3, 192, 192))
        np.testing.assert_allclose(tensor[0, :, 0, 0], [1, 0, 0])
        self.assertEqual((pet.category, pet.detector), ("dog", MODEL))
        self.assertIs(pet.appearance, encoder.describe.return_value)
        encoder.detect_with_hint.return_value = [], "cat"
        self.assertEqual(encoder.encode(image, []), [])
        encoder.pets.reset_mock()
        self.assertEqual(
            len(encoder.encode(image, [face] * MAX_SUBJECTS)), MAX_SUBJECTS
        )
        encoder.detect_with_hint.return_value = [("cat", (0, 0, 1, 1))], None
        self.assertEqual([o.category for o in encoder.encode(image, [])], ["cat"])
        encoder.pets.run.assert_not_called()
