"""Regression checks for retained worktree location discovery."""
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from scripts.tests.test_lane_runner import lane


class PreservedLocationsTest(unittest.TestCase):
    def test_symlinked_checkout_is_refused_by_both_consumers(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            host = SimpleNamespace(state=state)
            worktrees = state / "worktrees"
            worktrees.mkdir()
            outside = state / "outside"
            outside.mkdir()
            marker = outside / lane.disk_guard.PRESERVED_REPAIR
            marker.write_text("{}")
            (worktrees / "20261003T000000Z-JOV-7-devin-aaaaaa").symlink_to(
                outside, target_is_directory=True
            )
            with patch.object(lane.fleet_ledger, "external_held", return_value=set()):
                with self.assertRaises(lane.RecoveryHandoff) as caught:
                    lane.held_back_issues(host)
            self.assertEqual(caught.exception.evidence["reason"], "preserved-location-invalid")
            with self.assertRaises(lane.RecoveryHandoff):
                lane.preserved_run(host, issue="JOV-7")
            self.assertTrue(marker.exists())
