"""Regression tests for scripts/lanes/worktree_pool.py (pre-installed worktree pool, JOV-7705).

Real git repositories in a temp dir; pnpm install and the typecheck warm-up are stubbed.
Run with: python3 -m pytest scripts/tests/test_worktree_pool.py -q
"""
from __future__ import annotations

import fcntl
import importlib.util
import io
import os
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("worktree_pool", ROOT / "scripts/lanes/worktree_pool.py")
pool_mod = importlib.util.module_from_spec(spec)
sys.modules["worktree_pool"] = pool_mod
spec.loader.exec_module(pool_mod)


def git(cwd: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=True).stdout.strip()


class PoolTest(unittest.TestCase):
    def setUp(self):
        base = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.repo, self.root, self.out = base / "repo", base / "cache", base / "out"
        self.repo.mkdir()
        self.out.mkdir()
        git(self.repo, "init", "-q", "-b", "main")
        git(self.repo, "config", "user.email", "t@example.com")
        git(self.repo, "config", "user.name", "t")
        git(self.repo, "config", "commit.gpgsign", "false")
        (self.repo / "a.txt").write_text("one\n")
        hooks = self.repo / "scripts" / "hooks"
        hooks.mkdir(parents=True)
        (self.repo / ".husky").mkdir()
        for name in ("pre-commit", "pre-push"):
            hook = self.repo / ".husky" / name
            hook.write_text("#!/bin/sh\nexit 0\n")
            hook.chmod(0o755)
        installer = hooks / "configure-git-hooks.sh"
        installer.write_text('#!/usr/bin/env bash\nset -euo pipefail\nroot=$(git rev-parse --show-toplevel)\ngit -C "$root" config core.hooksPath .husky\n')
        installer.chmod(0o755)
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-q", "-m", "one")

        self.enterContext(patch.dict(os.environ, {"LANES_EXECUTION_BACKEND": "", "JOVIE_WORKTREE_POOL": "1"}))
        self.enterContext(patch.object(pool_mod, "INSTALL", ["true"]))
        usage = SimpleNamespace(total=200 * 2**30, free=100 * 2**30)
        self.disk = self.enterContext(patch.object(pool_mod.shutil, "disk_usage", return_value=usage))
        import worktree_pool_bootstrap
        self.enterContext(patch.object(worktree_pool_bootstrap, "strict_dependency_env", side_effect=lambda slot, env, run: env(slot)))

    def fill(self, **kw):
        kw.setdefault("warm", False)
        kw.setdefault("min_free_gb", 0)
        return pool_mod.fill(self.repo, kw.pop("size", 1), "main", root=self.root, **kw)

    def pool(self) -> Path:
        return pool_mod.pool_dir(self.repo, self.root)

    def test_empty_pool_takes_the_fresh_path_through_the_callers_sh(self):
        calls = []

        def sh(args, cwd=None, log=None):
            calls.append(args)
            subprocess.run(args, cwd=cwd, check=True, capture_output=True)
        source = pool_mod.take(self.repo, self.out / "w", "feat/x", "main", sh=sh, root=self.root)
        self.assertEqual(source, "fresh")
        self.assertEqual(calls, [["git", "worktree", "add", "-q", "-b", "feat/x", str(self.out / "w"), "main"]])
        self.assertEqual(git(self.out / "w", "branch", "--show-current"), "feat/x")

    def test_a_failed_fresh_add_through_a_non_raising_sh_raises(self):
        def sh(args, cwd=None, log=None):
            return subprocess.run(args, cwd=cwd, capture_output=True, text=True)  # records, never raises
        git(self.repo, "branch", "exists")
        with self.assertRaises(subprocess.CalledProcessError):
            pool_mod.take(self.repo, self.out / "w", "exists", "main", sh=sh, root=self.root)
        self.assertFalse((self.out / "w").exists())

    def test_filled_slot_is_moved_to_dest_on_the_new_branch_at_the_latest_base(self):
        self.assertEqual(len([a for a in self.fill() if a.startswith("built")]), 1)
        (self.repo / "a.txt").write_text("two\n")
        git(self.repo, "commit", "-qam", "two")
        dest = self.out / "w"
        self.assertEqual(pool_mod.take(self.repo, dest, "feat/y", "main", root=self.root), "pool")
        self.assertEqual(git(dest, "branch", "--show-current"), "feat/y")
        self.assertEqual((dest / "a.txt").read_text(), "two\n")
        self.assertEqual(pool_mod.ready_slots(self.pool()), [])
        self.assertEqual([p.name for p in self.pool().iterdir() if not p.name.startswith(".fill")], [])

    def test_detached_take_without_branch(self):
        self.fill()
        self.assertEqual(pool_mod.take(self.repo, self.out / "d", None, "main", root=self.root), "pool")
        self.assertEqual(git(self.out / "d", "branch", "--show-current"), "")

    def test_existing_branch_skips_the_pool_and_fails_like_worktree_add(self):
        self.fill()
        git(self.repo, "branch", "taken")
        with self.assertRaises(subprocess.CalledProcessError):
            pool_mod.take(self.repo, self.out / "w", "taken", "main", root=self.root)
        self.assertEqual(len(pool_mod.ready_slots(self.pool())), 1)

    def test_dirty_slot_is_discarded_and_the_fresh_path_used(self):
        self.fill()
        (pool_mod.ready_slots(self.pool())[0] / "stray.txt").write_text("x")
        log = io.StringIO()
        self.assertEqual(pool_mod.take(self.repo, self.out / "w", "feat/z", "main", log=log, root=self.root),
                         "fresh")
        self.assertIn("discarding slot", log.getvalue())
        self.assertFalse((self.out / "w" / "stray.txt").exists())

    def test_disabled_pool_is_never_consumed(self):
        self.fill()
        with patch.dict(os.environ, {"LANES_EXECUTION_BACKEND": "local-test"}):
            self.assertEqual(pool_mod.take(self.repo, self.out / "w", "feat/t", "main", root=self.root), "fresh")
            pool_mod.refill_in_background(self.repo)  # no-op when disabled
        self.assertEqual(len(pool_mod.ready_slots(self.pool())), 1)

    def test_not_a_git_checkout_reports_the_real_error(self):
        with self.assertRaises(subprocess.CalledProcessError):
            pool_mod.take(self.out, self.out / "w", "feat/n", "main", root=self.root)

    def test_fill_respects_the_configured_floor_and_gem_slot_reserve(self):
        for total, free, minimum in ((200 * 2**30, 100 * 2**30, 10**9), (983350071296, 52305563648, 30)):
            self.disk.return_value = SimpleNamespace(total=total, free=free)
            actions = self.fill(min_free_gb=minimum)
            self.assertTrue(actions[-1].startswith("stopped:"), actions)
            self.assertEqual(pool_mod.ready_slots(self.pool()), [])

    def test_fill_rebuilds_stale_and_half_built_slots_but_spares_a_claim_in_flight(self):
        self.fill()
        old = pool_mod.ready_slots(self.pool())[0]
        aged = time.time() - pool_mod.SLOT_MAX_AGE_S - 60
        os.utime(self.pool() / f"{old.name}{pool_mod.READY}", (aged, aged))
        (self.pool() / "slot-halfbuilt").mkdir()
        (self.pool() / "slot-moving").mkdir()
        (self.pool() / f"slot-moving{pool_mod.CLAIMED}").touch()
        actions = self.fill()
        self.assertIn(f"removed stale {old.name}", actions)
        self.assertIn("removed stale slot-halfbuilt", actions)
        self.assertTrue((self.pool() / "slot-moving").exists())
        self.assertEqual(len(pool_mod.ready_slots(self.pool())), 1)

    def test_old_ready_claim_survives_fill_and_drain_between_rename_and_move(self):
        self.fill()
        slot = pool_mod.ready_slots(self.pool())[0]
        marker = self.pool() / f"{slot.name}{pool_mod.READY}"
        old = time.time() - 3600
        os.utime(marker, (old, old))
        original_rename = os.rename
        interleaved = []

        def fill_after_claim(source, dest, *args, **kwargs):
            result = original_rename(source, dest, *args, **kwargs)
            if Path(source) == marker:
                interleaved.extend(self.fill(size=0))
                interleaved.extend(pool_mod.drain(self.repo, self.root))
            return result

        with patch.object(os, "rename", side_effect=fill_after_claim):
            source = pool_mod.take(self.repo, self.out / "claimed", "feat/claimed", "main", root=self.root)
        self.assertEqual(source, "pool", interleaved)
        self.assertEqual(interleaved, [])
        self.assertEqual((self.out / "claimed" / "a.txt").read_text(), "one\n")
        self.assertEqual(git(self.out / "claimed", "branch", "--show-current"), "feat/claimed")

    def test_slow_claim_is_owned_even_after_the_timestamp_grace(self):
        self.fill()
        slot = pool_mod.ready_slots(self.pool())[0]
        original_run = pool_mod.run
        interleaved = []

        def fill_before_move(args, **kwargs):
            if args[:3] == ["git", "worktree", "move"] and args[-2] == str(slot):
                future = time.time() + pool_mod.CLAIM_GRACE_S + 60
                with patch.object(pool_mod.time, "time", return_value=future):
                    interleaved.extend(self.fill(size=0))
            return original_run(args, **kwargs)

        with patch.object(pool_mod, "run", side_effect=fill_before_move):
            source = pool_mod.take(self.repo, self.out / "slow", "feat/slow", "main", root=self.root)
        self.assertEqual(source, "pool", interleaved)
        self.assertEqual(interleaved, [])

    def test_filler_process_cannot_remove_a_slot_owned_by_the_taker(self):
        self.fill()
        slot = pool_mod.ready_slots(self.pool())[0]
        old = time.time() - 3600
        os.utime(self.pool() / f"{slot.name}{pool_mod.READY}", (old, old))
        original_run = pool_mod.run
        child_results = []
        child_code = """
import sys
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0, sys.argv[1])
import worktree_pool
print(worktree_pool.fill(Path(sys.argv[2]), size=0, base="main", warm=False, root=Path(sys.argv[3])))
"""

        def run_filler_before_move(args, **kwargs):
            if args[:3] == ["git", "worktree", "move"] and args[-2] == str(slot):
                result = subprocess.run([sys.executable, "-c", child_code, str(ROOT / "scripts/lanes"),
                                         str(self.repo), str(self.root)], capture_output=True,
                                        text=True, check=True, timeout=15)
                child_results.append(result.stdout.strip())
            return original_run(args, **kwargs)

        with patch.object(pool_mod, "run", side_effect=run_filler_before_move):
            source = pool_mod.take(self.repo, self.out / "process", "feat/process", "main", root=self.root)
        self.assertEqual(source, "pool")
        self.assertEqual(child_results, ["[]"])
        self.assertIn(str(self.out / "process"), git(self.repo, "worktree", "list", "--porcelain"))

    def test_unverified_slot_ownership_preserves_pool_source(self):
        self.fill()
        slot = pool_mod.ready_slots(self.pool())[0]
        original_flock = fcntl.flock

        def deny_slot(handle, operation):
            if isinstance(handle, int) and os.fstat(handle).st_ino == slot.stat().st_ino:
                raise OSError("slot ownership unavailable")
            return original_flock(handle, operation)

        with patch.object(fcntl, "flock", side_effect=deny_slot):
            self.assertEqual(pool_mod.take(self.repo, self.out / "fallback", "feat/fallback", "main",
                                           root=self.root), "fresh")
            self.assertEqual(pool_mod.drain(self.repo, self.root), [])
            old = time.time() - pool_mod.SLOT_MAX_AGE_S - 60
            os.utime(self.pool() / f"{slot.name}{pool_mod.READY}", (old, old))
            self.assertEqual(self.fill(size=0), [])
        self.assertTrue(slot.is_dir())
        self.assertEqual((slot / "a.txt").read_text(), "one\n")

    def test_slot_replacement_during_ownership_proof_is_not_admitted(self):
        slot = self.out / "replaced"
        slot.mkdir()
        original_flock = fcntl.flock
        replacement = self.out / "original"

        def replace_after_lock(handle, operation):
            original_flock(handle, operation)
            slot.rename(replacement)
            slot.mkdir()
            (slot / "source.txt").write_text("new owner")

        with patch.object(fcntl, "flock", side_effect=replace_after_lock):
            with pool_mod.slot_lease(slot) as owned:
                self.assertFalse(owned)
        self.assertEqual((slot / "source.txt").read_text(), "new owner")
        self.assertTrue(replacement.is_dir())

    def test_fresh_claim_uses_claim_time_after_an_old_ready_marker(self):
        self.fill()
        slot = pool_mod.ready_slots(self.pool())[0]
        old = time.time() - 3600
        os.utime(self.pool() / f"{slot.name}{pool_mod.READY}", (old, old))
        with pool_mod.slot_lease(slot) as owned:
            self.assertTrue(owned)
            self.assertTrue(pool_mod.claim(slot))
        self.assertTrue(pool_mod.recently_claimed(slot, time.time()))
        self.assertEqual(self.fill(size=0), [])
        self.assertTrue(slot.is_dir())

    def test_abandoned_claim_preserves_dirty_and_unpublished_source(self):
        for dirty in (True, False):
            with self.subTest(dirty=dirty):
                self.fill()
                slot = pool_mod.ready_slots(self.pool())[0]
                self.assertTrue(pool_mod.claim(slot))
                (slot / "a.txt").write_text("unpublished work\n")
                if not dirty:
                    git(slot, "commit", "-qam", "unpublished")
                head = git(slot, "rev-parse", "HEAD")
                old = time.time() - pool_mod.CLAIM_GRACE_S - 60
                os.utime(self.pool() / f"{slot.name}{pool_mod.CLAIMED}", (old, old))
                actions = self.fill(size=0)
                self.assertIn(f"preserved abandoned claim {slot.name}", actions)
                self.assertEqual((slot / "a.txt").read_text(), "unpublished work\n")
                self.assertEqual(git(slot, "rev-parse", "HEAD"), head)

    def test_recycle_owns_moved_slot_until_ready_marker_is_published(self):
        path = self.finished("publishing")
        original_touch = Path.touch
        interleaved = []

        def fill_before_ready(marker, *args, **kwargs):
            if marker.suffix == pool_mod.READY:
                interleaved.extend(self.fill(size=0))
            return original_touch(marker, *args, **kwargs)

        with patch.object(Path, "touch", fill_before_ready):
            name = pool_mod.recycle(self.repo, path, "main", root=self.root)
        self.assertIsNotNone(name)
        slot = self.pool() / name
        self.assertEqual(interleaved, [])
        self.assertEqual(pool_mod.ready_slots(self.pool()), [slot])
        self.assertEqual((slot / "node_modules/dep.js").read_text(), "installed")
        self.assertIn(str(slot), git(self.repo, "worktree", "list", "--porcelain"))

    def test_one_filler_at_a_time(self):
        pool = self.pool()
        pool.mkdir(parents=True)
        with open(pool / ".fill.lock", "w") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.assertEqual(self.fill(), ["busy: another filler holds the lock"])
        git(self.out, "init", "-q")
        with pool_mod.slot_lease(pool.parent):
            self.assertEqual(pool_mod.fill(self.out, root=self.root), ["busy: another filler owns the cache root"])

    def test_failed_install_or_headroom_loss_leaves_no_slot(self):
        with patch.object(pool_mod, "INSTALL", ["false"]):
            actions = self.fill()
        self.assertTrue(actions[-1].startswith("failed"), actions)
        self.assertEqual([p for p in self.pool().iterdir() if p.is_dir()], [])
        self.disk.side_effect = [self.disk.return_value, SimpleNamespace(total=983350071296, free=49500000000)]
        self.assertIn("disk headroom after building the slot", self.fill()[-1])
        self.assertEqual(list(self.pool().glob("slot-*")), [])

    def test_warm_failure_is_not_fatal(self):
        with patch.object(pool_mod, "WARM", ["false"]):
            self.assertTrue(self.fill(warm=True)[-1].startswith("built"))

    def test_shed_drains_only_below_the_floor(self):
        self.fill()
        self.disk.side_effect = [OSError("unmounted"), SimpleNamespace(total=983350071296, free=52000000000),
                                 SimpleNamespace(total=983350071296, free=50000000000)]
        self.assertEqual(pool_mod.shed(self.repo, self.root, min_free_gb=10**9), [])
        self.assertEqual(pool_mod.shed(self.repo, self.root, min_free_gb=30), [])
        self.assertEqual(len(pool_mod.shed(self.repo, self.root, min_free_gb=30)), 1)
        self.assertEqual(pool_mod.ready_slots(self.pool()), [])
        self.assertEqual(pool_mod.shed(self.out, self.root, min_free_gb=10**9), [])

    def finished(self, name="done") -> Path:
        path = self.out / name
        pool_mod.take(self.repo, path, f"feat/{name}", "main", root=self.root)
        (path / "node_modules").mkdir()
        (path / "node_modules" / "dep.js").write_text("installed")
        (path / ".next").mkdir()
        git(self.repo, "config", "core.excludesFile", str(self.out / "ignore"))
        (self.out / "ignore").write_text("node_modules\n.next\n")
        return path

    def test_a_clean_finished_worktree_is_recycled_with_its_install_and_without_build_output(self):
        path = self.finished()
        slot = pool_mod.recycle(self.repo, path, "main", root=self.root)
        self.assertIsNotNone(slot)
        self.assertFalse(path.exists())
        moved = self.pool() / slot
        self.assertEqual(pool_mod.ready_slots(self.pool()), [moved])
        self.assertEqual((moved / "node_modules" / "dep.js").read_text(), "installed")
        self.assertFalse((moved / ".next").exists())
        self.assertEqual(git(moved, "branch", "--show-current"), "")
        self.assertIn("feat/done", git(self.repo, "branch", "--list", "feat/done"))  # the work survives
        self.assertEqual(pool_mod.take(self.repo, self.out / "next", "feat/next", "main", root=self.root), "pool")
        self.assertTrue((self.out / "next" / "node_modules" / "dep.js").exists())

    def test_dirty_preserved_full_or_disabled_worktrees_are_not_recycled(self):
        path = self.finished()
        (path / "a.txt").write_text("uncommitted\n")
        self.assertIsNone(pool_mod.recycle(self.repo, path, "main", root=self.root))
        git(path, "checkout", "--", "a.txt")
        (path / pool_mod.PRESERVED_REPAIR).write_text("{}")
        self.assertIsNone(pool_mod.recycle(self.repo, path, "main", root=self.root))
        (path / pool_mod.PRESERVED_REPAIR).unlink()
        self.assertIsNone(pool_mod.recycle(self.repo, path, "main", root=self.root, min_free_gb=10**9))
        self.assertIsNone(pool_mod.recycle(self.repo, path, "main", size=0, root=self.root))
        with patch.dict(os.environ, {"JOVIE_WORKTREE_POOL": "0"}):
            self.assertIsNone(pool_mod.recycle(self.repo, path, "main", root=self.root))
        self.assertIsNone(pool_mod.recycle(self.repo, self.out / "missing", "main", root=self.root))
        log = io.StringIO()
        self.assertIsNone(pool_mod.recycle(self.repo, path, "no-such-base", log=log, root=self.root))
        self.assertIn("not recycled", log.getvalue())
        self.disk.side_effect = [self.disk.return_value, SimpleNamespace(total=983350071296, free=49000000000)]
        self.assertIsNone(pool_mod.recycle(self.repo, path, "main", root=self.root))
        self.assertTrue(path.exists())

    def test_cli_never_removes_an_ignored_preserved_repair(self):
        path = self.finished("preserved")
        ignore = self.out / "ignore"
        ignore.write_text(ignore.read_text() + pool_mod.PRESERVED_REPAIR + "\n")
        marker = path / pool_mod.PRESERVED_REPAIR
        marker.write_text('{"unpublished": true}')
        self.assertTrue(pool_mod.is_clean(path), "the preservation marker is ignored")
        with patch.object(pool_mod, "CACHE_ROOT", self.root), redirect_stdout(io.StringIO()), \
             patch("sys.stderr", new_callable=io.StringIO):
            code = pool_mod.main(["--recycle", str(path), "--repo", str(self.repo), "--base", "main"])
        self.assertEqual(code, 1)
        self.assertTrue(path.exists())
        self.assertEqual(marker.read_text(), '{"unpublished": true}')
        self.assertIn("feat/preserved", git(self.repo, "branch", "--list", "feat/preserved"))

    def test_failed_ready_marker_restores_the_finished_checkout(self):
        path = self.finished("marker-failure")
        original_touch = Path.touch
        def fail_ready(marker, *args, **kwargs):
            if marker.suffix == pool_mod.READY:
                raise OSError("ready marker unavailable")
            return original_touch(marker, *args, **kwargs)
        log = io.StringIO()
        with patch.object(Path, "touch", fail_ready):
            self.assertIsNone(pool_mod.recycle(self.repo, path, "main", root=self.root, log=log))
        self.assertEqual((path / "node_modules/dep.js").read_text(), "installed")
        self.assertTrue(pool_mod.is_clean(path))
        self.assertIn(str(path), git(self.repo, "worktree", "list", "--porcelain"))
        self.assertEqual(list(self.pool().glob("slot-*")), [])
        self.assertIn("feat/marker-failure", git(self.repo, "branch", "--list", "feat/marker-failure"))
        self.assertIn("not recycled", log.getvalue())

    def test_cli_missing_recycle_path_refuses_without_mutation(self):
        missing = self.out / "missing"
        before = git(self.repo, "worktree", "list", "--porcelain")
        with patch.object(pool_mod, "CACHE_ROOT", self.root), redirect_stdout(io.StringIO()), \
                patch("sys.stderr", new_callable=io.StringIO) as errors:
            code = pool_mod.main(["--recycle", str(missing), "--repo", str(self.repo), "--base", "main"])
        self.assertEqual(code, 1)
        self.assertIn("missing", errors.getvalue())
        self.assertFalse(missing.exists())
        self.assertEqual(git(self.repo, "worktree", "list", "--porcelain"), before)
        self.assertFalse(self.pool().exists())
        self.assertFalse(pool_mod.is_clean(missing))

    def test_marker_and_rollback_failures_leave_no_orphan_and_keep_branch(self):
        path = self.finished("rollback-failure")
        original_run = pool_mod.run
        def fail_rollback(args, **kwargs):
            if args[:3] == ["git", "worktree", "move"] and args[-1] == str(path):
                raise subprocess.CalledProcessError(1, args)
            return original_run(args, **kwargs)
        with patch.object(Path, "touch", side_effect=OSError("marker unavailable")), \
                patch.object(pool_mod, "run", side_effect=fail_rollback):
            self.assertIsNone(pool_mod.recycle(self.repo, path, "main", root=self.root))
        self.assertEqual(list(self.pool().glob("slot-*")), [])
        self.assertNotIn(str(path), git(self.repo, "worktree", "list", "--porcelain"))
        self.assertNotIn(str(self.pool()), git(self.repo, "worktree", "list", "--porcelain"))
        self.assertIn("feat/rollback-failure", git(self.repo, "branch", "--list", "feat/rollback-failure"))

    def test_cli_recycles_removes_or_refuses(self):
        clean, full, dirty = self.finished("clean"), self.finished("full"), self.finished("dirty")
        (dirty / "a.txt").write_text("uncommitted\n")
        with patch.object(pool_mod, "CACHE_ROOT", self.root), redirect_stdout(io.StringIO()) as out, \
             patch("sys.stderr", new_callable=io.StringIO):
            common = ["--repo", str(self.repo), "--base", "main", "--size", "1"]
            self.assertEqual(pool_mod.main(["--recycle", str(clean), *common]), 0)
            self.assertEqual(pool_mod.main(["--recycle", str(full), *common]), 0)
            self.assertEqual(pool_mod.main(["--recycle", str(dirty), *common]), 1)
        self.assertIn("recycled into the pool", out.getvalue())
        self.assertIn("removed (pool full", out.getvalue())
        self.assertFalse(full.exists())
        self.assertTrue(dirty.exists())

    def test_cli_creates_a_worktree_and_reports_status(self):
        self.fill()
        with patch.object(pool_mod, "CACHE_ROOT", self.root), redirect_stdout(io.StringIO()) as out:
            self.assertEqual(pool_mod.main(["--repo", str(self.repo), "--status"]), 0)
            self.assertEqual(pool_mod.main([str(self.out / "c"), "-b", "feat/cli", "--base", "main",
                                            "--repo", str(self.repo), "--no-fetch", "--no-refill"]), 0)
            self.assertEqual(pool_mod.main(["--repo", str(self.repo), "--drain"]), 0)
        self.assertIn("ready 1/", out.getvalue())
        self.assertIn("ready from pool", out.getvalue())
        self.assertEqual(git(self.out / "c", "branch", "--show-current"), "feat/cli")

    def test_node_env_prefers_the_nvmrc_node(self):
        (self.out / ".nvmrc").write_text("v99.1.0\n")
        with tempfile.TemporaryDirectory() as home:
            bin_dir = Path(home) / ".nvm/versions/node/v99.1.0/bin"
            bin_dir.mkdir(parents=True)
            with patch.object(Path, "home", return_value=Path(home)):
                self.assertTrue(pool_mod.node_env(self.out)["PATH"].startswith(str(bin_dir)))
        self.assertEqual(pool_mod.node_env(self.out / "missing")["PATH"], os.environ["PATH"])

    def test_take_arms_tracked_git_hooks(self):
        dest = self.out / "hooked"
        source = pool_mod.take(self.repo, dest, "feat/hooks", "main", root=self.root)
        self.assertEqual(source, "fresh")
        self.assertEqual(git(dest, "config", "--get", "core.hooksPath"), ".husky")

    def test_take_fails_closed_when_the_hook_installer_is_missing(self):
        git(self.repo, "rm", "-q", "-f", "scripts/hooks/configure-git-hooks.sh")
        git(self.repo, "commit", "-q", "-m", "drop installer")
        dest = self.out / "nohooks"
        with self.assertRaises(RuntimeError) as raised:
            pool_mod.take(self.repo, dest, "feat/nohooks", "main", root=self.root)
        self.assertIn("hook installer missing", str(raised.exception))
        self.assertFalse(dest.exists())
        self.assertNotIn(str(dest), git(self.repo, "worktree", "list", "--porcelain"))

if __name__ == "__main__":
    unittest.main()
