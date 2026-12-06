"""Reserve destination capacity while a lane materializes a cold pnpm installation."""
from contextlib import ExitStack, contextmanager
import json
import os
from pathlib import Path
import shutil
import subprocess

import disk_guard
import worktree_pool
from worktree_pool_bootstrap import POOL_RUNTIME_RECEIPT, dependency_pins, strict_dependency_env


# Pool prebuild planning allowance plus one GiB retained for ongoing work.
COLD_BUDGET_BYTES = 8 * 2**30


class DiskAdmissionError(RuntimeError):
    pass


def pool_install_matches(worktree: Path) -> bool:
    modules = worktree / "node_modules"
    receipt = modules / POOL_RUNTIME_RECEIPT
    if modules.is_symlink() or receipt.is_symlink() or not (modules / ".modules.yaml").is_file():
        return False
    # take() checks out the requested base after claiming the slot. Its lockfile
    # can have changed since the pool built the installed dependency tree.
    try:
        if (modules / ".pnpm/lock.yaml").read_bytes() != (worktree / "pnpm-lock.yaml").read_bytes():
            return False
        pins = dependency_pins(worktree)
        if json.loads(receipt.read_text()) != list(pins):
            return False
        # Ordinary lane sh inherits PATH, which may differ from the pool builder.
        strict_dependency_env(worktree, lambda _: os.environ, worktree_pool.run, pins=pins)
        return True
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
        return False


@contextmanager
def install_lease(state: Path, worktree: Path, source: str):
    if source == "pool" and pool_install_matches(worktree):
        yield
        return

    with ExitStack() as locks:
        try:
            device = worktree.stat().st_dev
            paths = [state / "locks" / f"cold-install-{device}"]
            pool_root = worktree_pool.CACHE_ROOT / "worktree-pool"
            if worktree_pool.same_volume(pool_root, worktree):
                paths.append(pool_root)  # serialize against warm pool fills on this disk
            for path in paths:
                path.mkdir(parents=True, exist_ok=True)
                if not locks.enter_context(worktree_pool.slot_lease(path)):
                    raise DiskAdmissionError("dependency-install:cold-install-busy")
            check_headroom(worktree, COLD_BUDGET_BYTES, "cold-headroom")
            # A cold pnpm invocation may replace native dependencies even if the
            # old pin receipt is left on disk by pnpm itself.
            modules = worktree / "node_modules"
            if not modules.is_symlink():
                (modules / POOL_RUNTIME_RECEIPT).unlink(missing_ok=True)
        except OSError as error:
            raise DiskAdmissionError("dependency-install:disk-unobservable") from error
        yield
        check_headroom(worktree, 0, "after-install")


def check_headroom(worktree, reserve, stage):
    try:
        usage = shutil.disk_usage(worktree)
    except OSError as error:
        raise DiskAdmissionError("dependency-install:disk-unobservable") from error
    if usage.total <= 0:
        raise DiskAdmissionError("dependency-install:disk-unobservable")
    projected = round(100 * (usage.free - reserve) / usage.total, 1)
    if projected <= disk_guard.CRITICAL_PCT:
        raise DiskAdmissionError(f"dependency-install:{stage}:{projected}%")
