"""Exercise cold lane admission with real directory locks and synthetic disk capacity."""
from contextlib import ExitStack
import json
import multiprocessing
import os
import subprocess
import tempfile
import unittest
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lanes"))
import lane_runner as lane
import worktree_pool
from worktree_pool_bootstrap import POOL_RUNTIME_RECEIPT, install_pool_dependencies

GIB = 2**30


def hold(path, ready, release):
    with worktree_pool.slot_lease(path) as owned:
        assert owned
        ready.set()
        assert release.wait(15)


def usage(free):
    return SimpleNamespace(free=free, total=100 * GIB)


class ColdInstallTest(unittest.TestCase):
    def setUp(self):
        self.stack = ExitStack()
        self.addCleanup(self.stack.close)
        tmp = Path(self.stack.enter_context(tempfile.TemporaryDirectory()))
        host = SimpleNamespace(state=tmp / "state", repo=tmp)
        tree, root = tmp / "worktrees" / "first", tmp / "cache"
        tree.mkdir(parents=True)
        self.stack.enter_context(patch.object(worktree_pool, "CACHE_ROOT", root))
        self.stack.enter_context(patch.object(lane, "require_disk"))
        self.stack.enter_context(patch.object(lane, "sh"))
        self.fixture = host, tree, root

    def test_adopt_grok_defers_before_provider_or_gate(self):
        host, tree, _ = self.fixture
        pr = {"number": 123, "headRefName": "grok/fixture"}
        def checkout(host, args, log):
            Path(args[1]).mkdir(parents=True)
        with (
            patch.object(lane, "require_fix_target", return_value=pr),
            patch.object(lane, "gate_deferral", return_value=None),
            patch.object(lane, "add_worktree", side_effect=checkout),
            patch.object(lane, "gate_pr") as gate,
            patch.object(lane, "reap_run_processes"),
            patch.object(lane, "remove_worktree") as cleanup,
            patch("shutil.disk_usage", return_value=usage(13 * GIB)),
        ):
            receipt = lane._adopt_pr(host, "grok", pr, Mock())
        assert receipt["verdict"] == "disk-held"
        assert "cold-headroom" in receipt["reasons"][0]
        cleanup.assert_called_once()
        gate.assert_not_called()
        assert lane.sh.call_count == 1  # git fetch only

    def test_cold_contenders_and_refill_share_lease(self):
        host, tree, root = self.fixture
        pool = root / "worktree-pool"
        pool.mkdir(parents=True)
        ctx = multiprocessing.get_context("spawn")
        ready, release = ctx.Event(), ctx.Event()
        process = ctx.Process(target=hold, args=(pool, ready, release))
        process.start()
        try:
            assert ready.wait(10)
            with self.assertRaisesRegex(lane.DiskAdmissionError, "cold-install-busy"):
                lane.install_dependencies(host, tree, None)
            lane.sh.assert_not_called()
        finally:
            release.set()
            process.join(10)
        assert process.exitcode == 0
        with patch("shutil.disk_usage", return_value=usage(13 * GIB)):
            with self.assertRaisesRegex(lane.DiskAdmissionError, "cold-headroom"):
                lane.install_dependencies(host, tree, None)
        with patch("shutil.disk_usage", return_value=usage(14 * GIB)):
            lane.sh.side_effect = RuntimeError("pnpm")
            with self.assertRaisesRegex(RuntimeError, "pnpm"):
                lane.install_dependencies(host, tree, None)
            lane.sh.side_effect = None
            lane.install_dependencies(host, tree, None)
        assert lane.sh.call_count == 2

    def test_warm_requires_pool_provenance_and_pnpm_installation(self):
        host, tree, _ = self.fixture
        with patch("shutil.disk_usage", return_value=usage(10 * GIB)):
            with self.assertRaises(lane.DiskAdmissionError):
                lane.install_dependencies(host, tree, None, source="pool")
            modules = tree / "node_modules"
            modules.mkdir()
            (modules / ".modules.yaml").touch()
            (tree / "pnpm-lock.yaml").write_text("new lock")
            with self.assertRaises(lane.DiskAdmissionError):
                lane.install_dependencies(host, tree, None, source="pool")
            (modules / ".pnpm").mkdir()
            lock = modules / ".pnpm/lock.yaml"
            lock.write_text("previous lock")
            with self.assertRaises(lane.DiskAdmissionError):
                lane.install_dependencies(host, tree, None, source="pool")
            lock.write_text("new lock")
            with self.assertRaises(lane.DiskAdmissionError):
                lane.install_dependencies(host, tree, None, source="pool")
            (tree / ".nvmrc").write_text("24.22.3")
            (tree / "package.json").write_text(json.dumps({"packageManager": "pnpm@9.15.9"}))
            bins = tree.parent / "bin"
            bins.mkdir()
            for binary, version in (("node", "v24.22.3"), ("pnpm", "9.15.9")):
                shim = bins / binary
                shim.write_text(f"#!/bin/sh\nprintf '%s\\n' '{version}'\n")
                shim.chmod(0o700)
            subprocess.check_call(["git", "init", "-q", tree])
            with patch.dict(os.environ, {"PATH": f"{bins}:{os.environ['PATH']}"}):
                install_pool_dependencies(tree, tree, ["true"], lambda _: os.environ, worktree_pool.run)
                with self.assertRaises(lane.DiskAdmissionError):
                    lane.install_dependencies(host, tree, None)
                (tree / ".nvmrc").write_text("24.22.4")
                with self.assertRaises(lane.DiskAdmissionError):
                    lane.install_dependencies(host, tree, None, source="pool")
                (tree / ".nvmrc").write_text("24.22.3")
                (tree / "package.json").write_text(json.dumps({"packageManager": "pnpm@10.0.0"}))
                with self.assertRaises(lane.DiskAdmissionError):
                    lane.install_dependencies(host, tree, None, source="pool")
                (tree / "package.json").write_text(json.dumps({"packageManager": "pnpm@9.15.9"}))
                lane.install_dependencies(host, tree, None, source="pool")
                (bins / "node").write_text("#!/bin/sh\necho v22.23.1\n")
                with self.assertRaises(lane.DiskAdmissionError):
                    lane.install_dependencies(host, tree, None, source="pool")
        lane.sh.assert_called_once_with(lane.WORKTREE_INSTALL, cwd=tree, timeout=1800, log=None)

    def test_shared_modules_link_never_uses_or_invalidates_another_install_receipt(self):
        host, tree, _ = self.fixture
        shared = tree.parent / "shared"
        shared.mkdir()
        receipt = shared / POOL_RUNTIME_RECEIPT
        receipt.write_text("shared receipt")
        (tree / "node_modules").symlink_to(shared, target_is_directory=True)
        with patch("shutil.disk_usage", return_value=usage(20 * GIB)):
            lane.install_dependencies(host, tree, None, source="pool")
        self.assertEqual(receipt.read_text(), "shared receipt")

    def test_cold_overrun_is_held_and_lease_released(self):
        host, tree, _ = self.fixture
        with patch("shutil.disk_usage", side_effect=[usage(15 * GIB), usage(5 * GIB)]):
            with self.assertRaisesRegex(lane.DiskAdmissionError, "after-install"):
                lane.install_dependencies(host, tree, None)
        lane.sh.assert_called_once()
        with patch("shutil.disk_usage", return_value=usage(20 * GIB)):
            lane.install_dependencies(host, tree, None)
        self.assertEqual(lane.sh.call_count, 2)

    def test_two_worktrees_same_destination_device_and_unobservable_space(self):
        host, tree, _ = self.fixture
        second = tree.parent / "second"
        second.mkdir()
        with patch.object(worktree_pool, "same_volume", return_value=False), patch("shutil.disk_usage", return_value=usage(20 * GIB)):
            from cold_install import install_lease
            with install_lease(host.state, tree, "fresh"):
                with self.assertRaisesRegex(lane.DiskAdmissionError, "cold-install-busy"):
                    lane.install_dependencies(host, second, None)
            lane.install_dependencies(host, second, None)
        with patch("shutil.disk_usage", side_effect=OSError("unmounted")):
            with self.assertRaisesRegex(lane.DiskAdmissionError, "disk-unobservable"):
                lane.install_dependencies(host, tree, None)
        with patch("shutil.disk_usage", return_value=SimpleNamespace(total=0, free=0)):
            with self.assertRaisesRegex(lane.DiskAdmissionError, "disk-unobservable"):
                lane.install_dependencies(host, tree, None)
