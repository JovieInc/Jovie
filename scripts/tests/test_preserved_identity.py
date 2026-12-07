"""Recovery must not trust a stale configured placement record."""
import json
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from scripts.tests.test_lane_runner import lane


class PreservedIdentityTest(unittest.TestCase):
    def test_mismatched_device_holds_retained_repair(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            root = state / "worktrees"
            root.mkdir()
            runs = state / "runs"
            runs.mkdir()
            path = root / "20261207T000000Z-PR7-codex-fix-abcdef"
            path.mkdir()
            source = path / "repair.txt"
            source.write_text("unpublished repair")
            (path / lane.disk_guard.PRESERVED_REPAIR).write_text(json.dumps({"runId": path.name, "pr": 7}))
            prior = {"runId": path.name, "pr": 7, "preservedWorktree": str(path), "endedAt": "done",
                     "verdict": "disk-held", "execution": {"event": "attempt_finished", "identityDigest": "x",
                     "executionGeneration": 1, "workKey": "x", "fencingToken": "x"}}
            (runs / "ledger.jsonl").write_text(json.dumps(prior) + "\n")
            uuid = "9d3886d5-94bc-4ef4-a45f-b6b6e7f5b003"
            with patch.dict(os.environ, {"LANES_WORKTREE_DEVICE_UUID": uuid}), \
                 patch.object(lane.workspace_placement.os.path, "ismount", return_value=True), \
                 patch.object(lane.workspace_placement, "configured_device", return_value=root.stat().st_dev):
                lane.workspace_placement.record_legacy(state, path.name)
                self.assertEqual(lane.preserved_run(SimpleNamespace(state=state), pr=7)[0], path)
                with patch.object(lane.workspace_placement.os.path, "ismount", return_value=False):
                    with self.assertRaises(lane.RecoveryHandoff) as missing:
                        lane.preserved_run(SimpleNamespace(state=state), pr=7)
                    self.assertEqual(missing.exception.evidence["reason"], "preserved-placement-invalid")
                record = lane.workspace_placement.placement_path(state)
                row = json.loads(record.read_text())
                row["device"] += 1
                record.write_text(json.dumps(row) + "\n")
                with self.assertRaises(lane.RecoveryHandoff) as caught:
                    lane.preserved_run(SimpleNamespace(state=state), pr=7)
                self.assertEqual(caught.exception.evidence["reason"], "preserved-placement-invalid")
            self.assertEqual(source.read_text(), "unpublished repair")
