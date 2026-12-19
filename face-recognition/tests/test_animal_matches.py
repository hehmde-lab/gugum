from itertools import permutations
import unittest

import numpy as np

from animal_matches import DOG_PAIR, plan_matches


class AnimalMatchTest(unittest.TestCase):
    def test_only_isolated_mutual_dog_singletons_get_lower_cutoff(self):
        for score in [DOG_PAIR, DOG_PAIR - 0.001]:
            for dogs in [True, False]:
                groups = {
                    "a": np.array([[1, 0]], dtype=np.float32),
                    "b": np.array([[score, np.sqrt(1 - score**2)]], dtype=np.float32),
                }
                moves, offers = plan_matches(groups, {"a"}, lambda: True, dogs=dogs)
                if dogs and score == DOG_PAIR:
                    self.assertEqual(moves, {"a": "b"})
                    self.assertFalse(offers)
                else:
                    self.assertFalse(moves)
                    self.assertIn(("a", "b"), offers)

    def test_close_runner_on_either_side_vetoes_dog_pair(self):
        for order in permutations(zip("abc", np.radians([0, 30, -32]), strict=True)):
            groups = {
                key: np.array([[np.cos(angle), np.sin(angle)]], dtype=np.float32)
                for key, angle in order
            }
            moves, offers = plan_matches(groups, set(groups), lambda: True, dogs=True)
            self.assertFalse(moves)
            self.assertIn(("a", "b"), offers)

    def test_weak_dog_links_cannot_extend_groups_or_join_established_pairs(self):
        a = np.array([[1, 0]], dtype=np.float32)
        b = np.array([[0.87, np.sqrt(1 - 0.87**2)]], dtype=np.float32)
        for samples, pending in [
            ({"a": a, "b": b}, set()),
            ({"a": a, "b": np.vstack((b, b))}, {"a", "b"}),
            ({"a": a, "b": b, "c": b}, {"a", "b", "c"}),
        ]:
            moves, _ = plan_matches(samples, pending, lambda: True, dogs=True)
            self.assertNotIn("a", moves)
            self.assertNotIn("a", moves.values())

    def test_float32_auto_and_review_boundaries(self):
        for score, action in [
            (0.799, "none"),
            (0.80, "offer"),
            (0.899, "offer"),
            (0.90, "merge"),
        ]:
            with self.subTest(score=score):
                samples = {
                    "a": np.array([[1, 0]], dtype=np.float32),
                    "b": np.array([[score, np.sqrt(1 - score**2)]], dtype=np.float32),
                }
                moves, offers = plan_matches(samples, set(samples), lambda: True)
                self.assertEqual(bool(moves), action == "merge")
                self.assertEqual(bool(offers), action == "offer")

    def test_strongest_pair_wins_in_every_input_order(self):
        # A-B and B-C both exceed 0.90, but A-C is too weak.
        for order in permutations(zip("abc", np.radians([0, 19, 29]), strict=True)):
            groups = {
                key: np.array([[np.cos(angle), np.sin(angle)]], dtype=np.float32)
                for key, angle in order
            }
            moves, offers = plan_matches(groups, set(groups), lambda: True)
            self.assertEqual(moves, {"c": "b"})
            self.assertAlmostEqual(offers["a", "b"], np.cos(np.radians(29)), places=6)

    def test_equal_competing_pets_do_not_win_by_id(self):
        groups = {key: np.array([[1, 0]], dtype=np.float32) for key in "abc"}
        self.assertEqual(plan_matches(groups, {"c"}, lambda: True), ({}, {}))

    def test_two_best_pairs_are_reconsidered_together(self):
        for order in permutations(zip("abcd", np.radians([0, 1, 12, 13]), strict=True)):
            groups = {
                key: np.array([[np.cos(angle), np.sin(angle)]], dtype=np.float32)
                for key, angle in order
            }
            moves, offers = plan_matches(groups, set(groups), lambda: True)
            self.assertEqual(moves, {"b": "a", "c": "a", "d": "a"})
            self.assertFalse(offers)
