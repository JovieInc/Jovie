"""Private recovery for a stopped Gem worktree, followed by verified retirement."""

import hashlib
import json
import os
from pathlib import Path
import pwd
import stat
import subprocess
import tempfile

import checkout_capacity
import disk_guard
import git_housekeeping
import worktree_pool
from atomic_state import append_json_object


def _git(path, *args, env=None):
    return subprocess.run(['git', '-C', str(path), *args], env=env, check=True,
                          capture_output=True, timeout=120).stdout


def _payloads(path):
    return {
        'staged.patch': _git(path, 'diff', '--no-ext-diff', '--no-textconv', '--binary', '--cached'),
        'working.patch': _git(path, 'diff', '--no-ext-diff', '--no-textconv', '--binary'),
    }


def _untracked(path):
    ignored = {b'.jovie-preserved-repair.json', b'.codex-last-message.txt'}
    names = _git(path, 'ls-files', '--others', '--exclude-standard', '-z').split(b'\0')
    return [os.fsdecode(name) for name in names if name and name not in ignored]


def _hash(stream):
    result = hashlib.sha256()
    for block in iter(lambda: stream.read(1024 * 1024), b''):
        result.update(block)
    return result.hexdigest()


def _copy_source(root, name, destination=None):
    path = root / name
    if not path.is_relative_to(root) or path.parent.resolve() != path.parent:
        raise RuntimeError('Recovery path escapes the checkout')
    def identity(info):
        return info.st_dev, info.st_ino, info.st_mode, info.st_size, info.st_mtime_ns, info.st_ctime_ns

    before = path.lstat()
    mode = stat.S_IMODE(before.st_mode)
    if stat.S_ISLNK(before.st_mode):
        return {'name': name, 'target': os.readlink(path), 'mode': mode}
    if not stat.S_ISREG(before.st_mode):
        raise RuntimeError('Recovery found unsupported untracked data')
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as source:
        if identity(os.fstat(fd)) != identity(before):
            raise RuntimeError('Source changed before recovery')
        digest = _hash(source)
        if destination is not None:
            source.seek(0)
            with destination.open('xb') as out:
                for block in iter(lambda: source.read(1024 * 1024), b''):
                    out.write(block)
                out.flush()
                os.fsync(out.fileno())
            with destination.open('rb') as copy:
                if _hash(copy) != digest:
                    raise RuntimeError('Recovery copy verification failed')
        if identity(path.lstat()) != identity(before) or identity(os.fstat(fd)) != identity(before):
            raise RuntimeError('Source changed during recovery')
    return {'name': name, 'mode': mode, 'sha256': digest}


def _write(path, data):
    with path.open('xb') as out:
        out.write(data)
        out.flush()
        os.fsync(out.fileno())
    return path.read_bytes() == data


def _sync(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def _published(checkout):
    head = _git(checkout, 'rev-parse', 'HEAD').strip()
    branch = _git(checkout, 'rev-parse', '--abbrev-ref', 'HEAD').decode().strip()
    refs = ['refs/heads/main']
    if branch != 'HEAD':
        refs.append(f'refs/heads/{branch}')
    try:
        remote = _git(checkout, 'ls-remote', '--heads', 'origin', *refs)
    except subprocess.SubprocessError:
        return False
    for line in remote.splitlines():
        tip = line.split(b'\t', 1)[0]
        if tip == head:
            return True
        ancestry = subprocess.run(['git', '-C', str(checkout), 'merge-base', '--is-ancestor',
                                   head.decode(), tip.decode()], capture_output=True, timeout=20)
        if ancestry.returncode == 0:
            return True
    return False


def archive(repo, checkout, destination):
    if _git(checkout, 'ls-files', '--unmerged', '-z'):
        raise RuntimeError('Recovery requires resolving or exporting the conflicted index')
    head = _git(checkout, 'rev-parse', 'HEAD').strip()
    branch = _git(checkout, 'rev-parse', '--abbrev-ref', 'HEAD').strip()
    object_dir = Path(_git(repo, 'rev-parse', '--path-format=absolute', '--git-path', 'objects').decode().strip())
    base = _git(checkout, 'merge-base', 'HEAD', 'refs/remotes/origin/main').strip()
    owner = destination.lstat()
    if not stat.S_ISDIR(owner.st_mode) or owner.st_uid != os.geteuid() or owner.st_mode & 0o077:
        raise RuntimeError('Recovery directory is not private')
    scratch = Path(tempfile.mkdtemp(prefix='checkout-', dir=destination))
    patches = _payloads(checkout)
    if not all(_write(scratch / name, data) for name, data in patches.items()):
        raise RuntimeError('Recovery patch readback failed')
    files = [_copy_source(checkout, name, scratch / f'file-{index}')
             for index, name in enumerate(_untracked(checkout))]
    # Keep the prerequisite reachable in the same repository used by restore.
    ref = f'refs/jovie-recovery-base/{scratch.name}'
    _git(repo, '-c', 'core.fsync=reference', 'update-ref', ref, base.decode())
    if head != base:
        bundle = scratch / 'source.bundle'
        _git(checkout, 'bundle', 'create', str(bundle), 'HEAD', '^' + base.decode())
        with bundle.open('rb') as handle:
            os.fsync(handle.fileno())
        _git(repo, 'bundle', 'verify', str(bundle))
        if _git(repo, 'bundle', 'list-heads', str(bundle)).split()[0] != head:
            raise RuntimeError('Recovery bundle head differs')
    # Replay the staged patch and compare the exact tree object before trusting it.
    env = {**os.environ, 'GIT_INDEX_FILE': str(scratch / 'verify.index'),
           'GIT_OBJECT_DIRECTORY': str(object_dir)}
    _git(checkout, 'read-tree', head.decode(), env=env)
    if patches['staged.patch']:
        _git(checkout, 'apply', '--cached', str(scratch / 'staged.patch'), env=env)
    if _git(checkout, 'write-tree', env=env) != _git(checkout, 'write-tree'):
        raise RuntimeError('Recovery index reconstruction differs')
    if patches['working.patch']:
        _git(checkout, 'apply', '--cached', '--check', str(scratch / 'working.patch'), env=env)
    if (_git(checkout, 'rev-parse', 'HEAD').strip() != head or _payloads(checkout) != patches or
            [_copy_source(checkout, name) for name in _untracked(checkout)] != files):
        raise RuntimeError('Checkout changed during recovery')
    receipt = {'head': head.decode(), 'branch': branch.decode(), 'base': base.decode(),
               'baseRef': ref, 'repo': str(repo), 'checkout': str(checkout), 'untracked': files,
               'patches': {name: hashlib.sha256(data).hexdigest() for name, data in patches.items()}}
    if not _write(scratch / 'verified.json', json.dumps(receipt).encode()):
        raise RuntimeError('Recovery receipt readback differs')
    _sync(scratch)
    _sync(destination)
    return scratch


def retire(repo, checkout, pid=None):
    """Operate only on an admitted checkout owned by this worker."""
    repo, checkout = Path(repo).resolve(), Path(checkout).resolve()
    if not checkout.exists():
        checkout_capacity.release(repo, checkout)
        return False, 'checkout absent'
    if not checkout_capacity.owned(repo, checkout, pid):
        return False, 'checkout permit not owned'
    try:
        git_housekeeping.quiesce(checkout)
        mounts = disk_guard.mount_points()
        if mounts is None or any(mount == checkout or mount.is_relative_to(checkout) for mount in mounts):
            return False, 'checkout mount safety unverified'
        if disk_guard.busy_reason(checkout):
            return False, 'checkout has active processes'
        published = _published(checkout)
        status = _git(checkout, 'status', '--porcelain=v1', '-z', '--untracked-files=all')
        recovery = None
        if status or not published:
            mount = Path('/srv/cache')
            if not mount.is_mount():
                return False, 'checkout recovery mount unavailable'
            destination = mount / pwd.getpwuid(os.geteuid()).pw_name / 'jovie-checkout-recovery'
            destination.mkdir(mode=0o700, exist_ok=True)
            recovery = archive(repo, checkout, destination)
        if disk_guard.busy_reason(checkout):
            return False, 'checkout became active before removal'
        def invoke(args):
            return subprocess.run(['git', '-C', str(repo), *args], capture_output=True, text=True, timeout=120)
        absent, error = git_housekeeping.remove_linked_worktree(invoke, checkout)
        if not absent or not checkout_capacity.release(repo, checkout):
            return False, error or 'checkout removal or permit readback failed'
        return True, str(recovery) if recovery else 'published'
    except (OSError, RuntimeError, KeyError, subprocess.SubprocessError) as error:
        return False, f'{type(error).__name__}: {error}'[:240]


def reconcile_interrupted(state: Path):
    if not checkout_capacity.enabled():
        return None
    capacity = checkout_capacity.Capacity(checkout_capacity.state_root(), checkout_capacity._gem_inventory)
    capacity.inventory()
    subject = capacity.adopt_interrupted(os.getpid())
    if subject is None:
        return None
    removed, reason = retire(*subject)
    receipt = {'worktree': str(subject[1]), 'status': 'removed' if removed else 'held', 'reason': reason}
    append_json_object(state / 'runs' / 'gem-checkout-reconciliations.jsonl', receipt)
    return receipt


def finalize_gem_checkout(lane, repo: Path, worktree: Path, receipt: dict) -> bool:
    if not worktree.exists():
        checkout_capacity.release(repo, worktree)
        return False
    if not checkout_capacity.owned(repo, worktree):
        return False  # Existing worktrees are governed by the separately approved drain.
    lane.reap_run_processes(worktree, receipt)
    removed, detail = retire(repo, worktree)
    receipt["worktreeFinalization"] = {"status": "removed" if removed else "held", "detail": detail}
    if not removed:
        lane.preserve_repair(worktree, receipt)
    return removed


def record_worktree_disposition(lane, host, worktree: Path, verdict: str, reason: str | None = None) -> None:
    """Receipt for every cleanup decision — the journal is the audit, not the act."""
    try:
        runs = host.state / "runs"
        runs.mkdir(parents=True, exist_ok=True)
        with open(runs / "worktree-removals.jsonl", "a") as out:
            out.write(json.dumps({"schema": "jovie-worktree-removal/v1", "worktree": str(worktree),
                                  "verdict": verdict, "reason": reason, "owner": lane.HOST,
                                  "at": lane.now_iso()}) + "\n")
    except OSError:
        pass


def remove_worktree(lane, host, worktree: Path) -> bool:
    """True only when source has verified custody and the worktree has retired."""
    if checkout_capacity.enabled():
        return retire(host.repo, worktree)[0]
    if not worktree.exists():
        checkout_capacity.release(host.repo, worktree)
        return False
    if (worktree / disk_guard.PRESERVED_REPAIR).exists():
        return False
    # A maintenance child started before this config was in effect still holds
    # index.lock. Wait for it to leave; do not treat that writer as unpublished source.
    git_housekeeping.quiesce(worktree)
    busy = lane.worktree_busy(worktree)
    if busy:
        record_worktree_disposition(lane, host, worktree, "preserved", busy)
        lane.preserve_repair(worktree, {"runId": worktree.name, "reasons": [f"cleanup-not-idle:{busy}"]})
        return False
    status = lane.sh(["git", "status", "--porcelain", *disk_guard.SOURCE_PATHSPEC], cwd=worktree)
    if status.returncode or status.stdout.strip():
        record_worktree_disposition(lane, host, worktree, "preserved", "source-unverified")
        lane.preserve_repair(worktree, {"runId": worktree.name, "reasons": ["cleanup-source-unverified"]})
        return False
    reason = "publication-unverified"
    try:
        # Local refs (including HEAD itself) are not publication. Refresh every
        # origin branch atomically and prune deleted refs before trusting ancestry.
        fetched = lane.sh(["git", "fetch", "-q", "--atomic", "--prune", "--no-tags",
                      "--no-recurse-submodules", "origin", "+refs/heads/*:refs/remotes/origin/*"],
                     cwd=worktree, timeout=30)
        head = (lane.sh(["git", "rev-parse", "--verify", "HEAD"], cwd=worktree, timeout=30)
                if fetched.returncode == 0 else None)
        unpushed = (lane.sh(["git", "rev-list", "--count", head.stdout.strip(), "--not", "--remotes=origin"],
                       cwd=worktree, timeout=30)
                    if head is not None and head.returncode == 0 and head.stdout.strip() else None)
        if unpushed is not None and unpushed.returncode == 0:
            count = unpushed.stdout.strip()
            if count == "0":
                reason = None
            elif count.isdecimal():
                reason = "unpublished-work"
    except (OSError, subprocess.SubprocessError):
        pass  # unknown publication is never permission to destroy source
    if reason:
        record_worktree_disposition(lane, host, worktree, "preserved", reason)
        lane.preserve_repair(worktree, {"runId": worktree.name, "reasons": [f"cleanup-{reason}"]})
        return False
    # The origin read may have taken time; recheck live ownership and source.
    git_housekeeping.quiesce(worktree)
    busy = lane.worktree_busy(worktree)
    status = lane.sh(["git", "status", "--porcelain", *disk_guard.SOURCE_PATHSPEC], cwd=worktree)
    current_head = lane.sh(["git", "rev-parse", "--verify", "HEAD"], cwd=worktree, timeout=30)
    if (busy or status.returncode or status.stdout.strip() or current_head.returncode or
            current_head.stdout.strip() != head.stdout.strip()):
        reason = f"cleanup-not-idle:{busy}" if busy else "cleanup-source-unverified"
        record_worktree_disposition(lane, host, worktree, "preserved", reason)
        lane.preserve_repair(worktree, {"runId": worktree.name, "reasons": [reason]})
        return False
    # Proven clean and published: hand it to the next run installed, instead of spending
    # minutes deleting ~230k node_modules files (JOV-7723).
    slot = worktree_pool.recycle(host.repo, worktree)
    if not slot:
        record_worktree_disposition(lane, host, worktree, "remove-started")
        removed, error = git_housekeeping.remove_linked_worktree(
            lambda args: lane.sh(["git", *args], cwd=host.repo, timeout=120), worktree)
        if removed:
            checkout_capacity.release(host.repo, worktree)
        record_worktree_disposition(lane, host, worktree, "removed" if removed else "retained", error or None)
        return removed
    record_worktree_disposition(lane, host, worktree, "recycled", slot)
    return True


def cleanup_binding(lane, repo: Path, worktree: Path, branch: str | None, receipt: dict, setup_failed) -> None:
    """Unpublished or uncommitted work is preserved; a clean, pushed checkout is removed."""
    if checkout_capacity.enabled():
        if lane.finalize_gem_checkout(repo, worktree, receipt) and branch:
            lane.sh(["git", "branch", "-D", branch], cwd=repo)
        return
    if not worktree.exists():
        return
    if receipt.get("verdict") != "disk-held":
        lane.reap_run_processes(worktree, receipt)
    status = lane.sh(["git", "status", "--porcelain", *lane.disk_guard.SOURCE_PATHSPEC], cwd=worktree)
    unpushed = lane.sh(["git", "rev-list", "--count", "HEAD", "--not", "--remotes=origin"], cwd=worktree)
    # No agent ran in a setup failure, so the checkout holds no work worth preserving.
    if not setup_failed(receipt) and (
            receipt.get("verdict") == "disk-held" or status.returncode or status.stdout.strip()
            or unpushed.returncode or unpushed.stdout.strip() != "0"):
        lane.preserve_repair(worktree, receipt)
        return
    lane.sh(["git", "worktree", "remove", "--force", str(worktree)], cwd=repo)
    if branch:
        lane.sh(["git", "branch", "-D", branch], cwd=repo)
