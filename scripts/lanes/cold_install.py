"""Reserve destination capacity while a lane materializes a cold pnpm installation."""
from contextlib import ExitStack, contextmanager
from pathlib import Path
import shutil

import disk_guard
import worktree_pool


# Pool prebuild planning allowance plus one GiB retained for ongoing work.
COLD_BUDGET_BYTES = 8 * 2**30


class DiskAdmissionError(RuntimeError):
    pass


def pool_install_matches(worktree: Path) -> bool:
    modules = worktree / "node_modules"
    if not (modules / ".modules.yaml").is_file():
        return False
    # take() checks out the requested base after claiming the slot. Its lockfile
    # can have changed since the pool built the installed dependency tree.
    try:
        return (modules / ".pnpm/lock.yaml").read_bytes() == (worktree / "pnpm-lock.yaml").read_bytes()
    except OSError:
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
            usage = shutil.disk_usage(worktree)
            if usage.total <= 0:
                raise DiskAdmissionError("dependency-install:disk-unobservable")
            projected = round(100 * (usage.free - COLD_BUDGET_BYTES) / usage.total, 1)
            if projected <= disk_guard.CRITICAL_PCT:
                raise DiskAdmissionError(f"dependency-install:cold-headroom:{projected}%")
        except OSError as error:
            raise DiskAdmissionError("dependency-install:disk-unobservable") from error
        yield
