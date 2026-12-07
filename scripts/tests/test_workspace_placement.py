"""Placement records must never authorize a different workspace or device."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import os
from types import SimpleNamespace
from contextlib import ExitStack
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lanes"))
import workspace_placement as placement


class PlacementTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.state = Path(self.temp.name)
        (self.state / "worktrees").mkdir()
        (self.state / "runs").mkdir()
        self.uuid = "9d3886d5-94bc-4ef4-a45f-b6b6e7f5b003"
        self.env = patch.dict(os.environ, {"LANES_WORKTREE_DEVICE_UUID": self.uuid})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.mount = patch.object(placement.os.path, "ismount", return_value=True)
        self.mount.start()
        self.addCleanup(self.mount.stop)
        self.dev = patch.object(placement, "configured_device", return_value=(self.state / "worktrees").stat().st_dev)
        self.dev.start()
        self.addCleanup(self.dev.stop)

    def test_record_and_legacy_compatibility(self):
        expected = self.state / "worktrees" / "run-1"
        self.assertEqual(placement.read_legacy(self.state, "run-1"), expected)
        self.assertEqual(placement.record_legacy(self.state, "run-1"), expected)
        self.assertEqual(placement.read_legacy(self.state, "run-1"), expected)
        with self.assertRaises(ValueError):
            placement.record_legacy(self.state, "run-1")

    def test_removed_configuration_cannot_ignore_existing_records(self):
        placement.record_legacy(self.state, "run-1")
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(ValueError):
                placement.read_legacy(self.state, "run-1")

    def test_out_of_scope_record_fails_closed(self):
        placement.record_legacy(self.state, "run-1")
        ledger = placement.placement_path(self.state)
        row = json.loads(ledger.read_text())
        row["path"] = str(self.state / "elsewhere")
        ledger.write_text(json.dumps(row) + "\n")
        with self.assertRaises(ValueError):
            placement.read_legacy(self.state, "other-run")

    def test_invalid_and_escaped_paths_refuse(self):
        for name in ("../escape", "/absolute", "", ".", ".."):
            with self.subTest(name=name), self.assertRaises(ValueError):
                placement.read_legacy(self.state, name)
        (self.state / "worktrees" / "run-1").symlink_to(self.state, target_is_directory=True)
        with self.assertRaises(ValueError):
            placement.read_legacy(self.state, "run-1")

    def test_malformed_and_replaced_root_fail_closed(self):
        placement.record_legacy(self.state, "run-1")
        ledger = placement.placement_path(self.state)
        row = json.loads(ledger.read_text())
        row["device"] += 1
        ledger.write_text(json.dumps(row) + "\n")
        with self.assertRaises(ValueError):
            placement.read_legacy(self.state, "run-1")
        ledger.write_text("not json\n")
        with self.assertRaises(ValueError):
            placement.read_legacy(self.state, "run-1")
        (self.state / "worktrees").rmdir()
        with self.assertRaises(FileNotFoundError):
            placement.read_legacy(self.state, "run-1")


class AdoptPlacementTest(unittest.TestCase):
    def test_adopt_records_identity_before_git_checkout(self):
        from scripts.tests.test_lane_runner import lane
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            (state / "worktrees").mkdir()
            host = SimpleNamespace(state=state, repo=state)
            pr = {"number": 7, "headRefName": "draft", "labels": []}
            observed = []
            def add(host, args, log):
                path = Path(args[-2])
                self.assertEqual(placement.read_legacy(state, path.name), path)
                self.assertTrue(placement.placement_path(state).is_file())
                observed.append(path)
            with ExitStack() as stack:
                stack.enter_context(patch.dict(os.environ, {"LANES_WORKTREE_DEVICE_UUID": "9d3886d5-94bc-4ef4-a45f-b6b6e7f5b003"}))
                stack.enter_context(patch.object(placement.os.path, "ismount", return_value=True))
                stack.enter_context(patch.object(placement, "configured_device", return_value=(state / "worktrees").stat().st_dev))
                for name, value in {"require_fix_target": lambda *a, **k: pr,
                                    "gate_deferral": lambda *a, **k: None,
                                    "require_disk": lambda *a, **k: None,
                                    "sh": lambda *a, **k: None,
                                    "add_worktree": add,
                                    "install_dependencies": lambda *a, **k: None,
                                    "gate_pr": lambda *a, **k: {"verdict": "passed"},
                                    "reap_run_processes": lambda *a, **k: None,
                                    "remove_worktree": lambda *a, **k: True}.items():
                    stack.enter_context(patch.object(lane, name, value))
                result = lane._adopt_pr(host, "grok", pr, object())
            self.assertEqual(result["verdict"], "passed")
            self.assertEqual(len(observed), 1)
            self.assertEqual(result["worktree"], str(observed[0]))


class UnconfiguredPlacementTest(unittest.TestCase):
    def test_fresh_unconfigured_host_retains_legacy_path_without_record(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {}, clear=True):
            state = Path(tmp)
            self.assertEqual(placement.record_legacy(state, "run-1"), state / "worktrees" / "run-1")
            self.assertFalse((state / "runs").exists())

    def test_configured_missing_or_wrong_mount_is_refused_before_record(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {"LANES_WORKTREE_DEVICE_UUID": "9d3886d5-94bc-4ef4-a45f-b6b6e7f5b003"}):
            state = Path(tmp)
            with self.assertRaises((FileNotFoundError, ValueError)):
                placement.record_legacy(state, "run-1")
            (state / "worktrees").mkdir()
            with patch.object(placement.os.path, "ismount", return_value=True), patch.object(placement, "configured_device", return_value=-1):
                with self.assertRaises(ValueError):
                    placement.record_legacy(state, "run-1")
            self.assertFalse((state / "runs").exists())
