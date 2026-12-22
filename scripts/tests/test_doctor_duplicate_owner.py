"""A doctor alert issue marked Duplicate reopens once its target closes (JOV-17839).

Run with:
    python3 -m unittest scripts/tests/test_doctor_duplicate_owner.py -v
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_doctor_keys as keys_suite  # noqa: E402  (shared Linear fake and tracker harness)


class DuplicateOwnerTest(keys_suite.TrackerHarness):
    """JOV-17839: an alert issue marked Duplicate stays quiet only while its target is open."""
    KEY = "repo-headroom-low"

    def opened_then_marked_duplicate(self, target_state):
        linear = keys_suite.LinearFake()
        tracker = self.tracker(linear)
        state = self.tick(tracker, {}, {self.KEY: "19% free"})
        owner = state["issues"][self.KEY]["id"]
        linear.issues["TARGET"] = {"title": "prune", "description": "", "state": target_state}
        linear.issues[owner].update(state="duplicate", relations=[("related", "OTHER"), ("duplicate", "TARGET")])
        linear.issues["OTHER"] = {"title": "other", "description": "", "state": "started"}
        return linear, tracker, state, owner

    def test_firing_alert_reopens_its_duplicate_once_the_target_closes(self):
        linear, tracker, state, owner = self.opened_then_marked_duplicate("started")
        state = self.tick(tracker, state, {self.KEY: "12% free"}, advance=3700)
        self.assertEqual(linear.issues[owner]["state"], "duplicate")
        linear.issues["TARGET"]["state"] = "completed"
        state = self.tick(tracker, state, {self.KEY: "9% free"}, advance=600)
        self.assertEqual(linear.issues[owner]["state"], "duplicate", "checked at most hourly")
        state = self.tick(tracker, state, {self.KEY: "9% free"}, advance=3700)
        self.assertEqual(linear.issues[owner]["state"], "triage")
        self.assertIn("9% free", linear.comments[-1][1])
        self.assertEqual(state["issues"][self.KEY]["id"], owner)
        self.assertEqual(len(linear.non_rollup()), 3, "reopened, never twinned")

    def test_a_refire_with_lost_state_reopens_a_settled_duplicate_only(self):
        for target_state, expected in (("canceled", "triage"), ("started", "duplicate")):
            with self.subTest(target=target_state):
                linear, tracker, _state, owner = self.opened_then_marked_duplicate(target_state)
                state = self.tick(tracker, {}, {self.KEY: "9% free"})
                self.assertEqual(linear.issues[owner]["state"], expected)
                self.assertEqual(state["issues"][self.KEY]["id"], owner)

    def test_unreadable_target_leaves_the_duplicate_alone(self):
        linear, tracker, state, owner = self.opened_then_marked_duplicate("completed")
        linear.relations_down = True
        self.tick(tracker, state, {self.KEY: "9% free"}, advance=3700)
        self.assertEqual(linear.issues[owner]["state"], "duplicate")


if __name__ == "__main__":
    unittest.main()
