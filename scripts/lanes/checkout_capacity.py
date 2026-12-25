"""Gem's host-wide limit on mutable job checkouts."""

import argparse
from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
import re
from pathlib import Path
import socket
import stat
import subprocess
import tempfile

LIMIT = 10
OVERFLOW_KEY = "checkout-capacity-exceeded"
HOST = socket.gethostname().split('.')[0]


class CheckoutCapacityError(RuntimeError):
    pass


def enabled():
    return (HOST == 'gem' and os.environ.get('LANES_SELFTEST') != '1'
            and os.environ.get('LANES_EXECUTION_BACKEND') != 'local-test')


def state_root():
    # Both the user service and interactive SSH preflight must share this lock.
    return Path.home() / '.local/state/jovie-lanes/checkout-capacity'


def release_dependency_root(lock, *, volume=Path('/srv/cache')):
    """Find an owner-private, lockfile-addressed install with no Git worktree."""
    cache = volume / Path.home().name / 'jovie-release-dependencies' / hashlib.sha256(lock).hexdigest()
    try:
        info = cache.lstat()
        if (volume.is_mount() and cache.resolve() == cache and stat.S_ISDIR(info.st_mode)
                and info.st_uid == os.geteuid() and not info.st_mode & 0o077
                and (cache / 'pnpm-lock.yaml').read_bytes() == lock):
            return cache
    except OSError:
        pass
    return None


def _process_identity(pid):
    try:
        return Path(f'/proc/{pid}/stat').read_text().rsplit(')', 1)[1].split()[19]
    except (FileNotFoundError, ProcessLookupError):
        return None


def _registered(repo):
    output = subprocess.run(['git', '-C', str(repo), 'worktree', 'list', '--porcelain', '-z'],
                            check=True, capture_output=True, timeout=20).stdout
    return {str(Path(os.fsdecode(field[9:])).resolve())
            for field in output.split(b'\0') if field.startswith(b'worktree ')}


def mount_points(source) -> set[Path] | None:
    """Every mount point on this host, or None when the table is unreadable (fail closed)."""
    try:
        lines = source.read_text().splitlines()
    except OSError:
        return None
    decode = lambda text: re.sub(r"\\([0-7]{3})", lambda match: chr(int(match.group(1), 8)), text)
    return {Path(decode(line.split()[4])) for line in lines if len(line.split()) > 4}


def _gem_inventory():
    home = Path.home()
    state = state_root().parent
    if any(not root.is_mount() for root in (Path('/srv/worktrees'), Path('/srv/cache'))):
        raise CheckoutCapacityError('Gem checkout volumes are unavailable')
    preflight = [home / 'wt/remote-preflight']
    config = home / '.config/jovie-lanes/remote-preflight-root'
    if config.exists():
        configured = Path(config.read_text().strip())
        if not configured.is_absolute() or configured.resolve() != configured:
            raise CheckoutCapacityError('Invalid Gem preflight root')
        preflight.append(configured)
    job_roots = [state / 'worktrees', *preflight]
    job_roots.extend(state.glob('bindings/*/worktrees'))
    job_roots.extend((home / '.cache/jovie/worktree-pool').glob('*'))
    directories = set()
    for root in job_roots:
        try:
            for child in root.iterdir():
                if child.name == '_repo' or child.name.startswith('.'):
                    continue
                if stat.S_ISDIR(child.lstat().st_mode):
                    directories.add(str(child.resolve()))
        except FileNotFoundError:
            if root.exists():
                raise CheckoutCapacityError('Gem checkout inventory changed during admission')
    return directories


class Capacity:
    def __init__(self, root, inventory, identity=_process_identity, registered=_registered):
        self.root = Path(root)
        self.inventory = inventory
        self.identity = identity
        self.registered = registered

    @contextmanager
    def _locked(self):
        self.root.mkdir(mode=0o700, exist_ok=True)
        info = self.root.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o077:
            raise CheckoutCapacityError('Invalid Gem checkout state permissions')
        with os.fdopen(os.open(self.root / 'lock', os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600), 'w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            yield

    def _sync(self):
        fd = os.open(self.root, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)

    def _record_path(self, checkout):
        return self.root / (hashlib.sha256(os.fsencode(checkout)).hexdigest() + '.json')

    def _absent(self, checkout, repo):
        return not os.path.lexists(checkout) and checkout not in self.registered(repo)

    def reserve(self, repo, checkout, pid):
        repo, checkout = str(Path(repo).resolve()), str(Path(checkout).resolve())
        with self._locked():
            physical = self.inventory()
            if len(physical) >= LIMIT:
                raise CheckoutCapacityError(f'Gem checkout cap held: {len(physical)}/{LIMIT} directories')
            outstanding = set()
            for path in self.root.glob('*.json'):
                row = json.loads(path.read_text())
                other = row['checkout']
                if (self.identity(row['pid']) != row['start'] and
                        other not in physical and self._absent(other, row['repo'])):
                    path.unlink()
                    self._sync()
                else:
                    outstanding.add(other)
            if checkout in physical | outstanding or os.path.lexists(checkout):
                raise CheckoutCapacityError('Gem checkout path is already occupied')
            if len(physical | outstanding) >= LIMIT:
                raise CheckoutCapacityError('Gem checkout cap held: ten permits occupied')
            start = self.identity(pid)
            if start is None:
                raise CheckoutCapacityError('Gem checkout owner is unavailable')
            row = dict(repo=repo, checkout=checkout, pid=pid, start=start)
            with tempfile.NamedTemporaryFile(mode='w', dir=self.root, delete=False) as intent:
                json.dump(row, intent)
                intent.flush()
                os.fsync(intent.fileno())
            os.replace(intent.name, self._record_path(checkout))
            self._sync()

    def release(self, repo, checkout):
        repo, checkout = str(Path(repo).resolve()), str(Path(checkout).resolve())
        with self._locked():
            record = self._record_path(checkout)
            if not record.exists():
                return False
            row = json.loads(record.read_text())
            if row['repo'] != repo or row['checkout'] != checkout or not self._absent(checkout, repo):
                return False
            record.unlink()
            self._sync()
            return True

    def adopt_interrupted(self, pid):
        """Transfer at most one dead worker's intent, never a pre-rollout checkout."""
        with self._locked():
            for path in sorted(self.root.glob('*.json')):
                row = json.loads(path.read_text())
                if row.get('reconciled') or self.identity(row['pid']) == row['start']:
                    continue
                if self._absent(row['checkout'], row['repo']):
                    path.unlink()
                    self._sync()
                    continue
                start = self.identity(pid)
                if start is None:
                    return None
                row.update(pid=pid, start=start, reconciled=True)
                with tempfile.NamedTemporaryFile(mode='w', dir=self.root, delete=False) as intent:
                    json.dump(row, intent)
                    intent.flush()
                    os.fsync(intent.fileno())
                os.replace(intent.name, path)
                self._sync()
                return Path(row['repo']), Path(row['checkout'])
        return None

    def probe(self, pid):
        """The admission picture reserve() would use, without writing a permit or deleting one.

        Dead permits reserve() would drop are not counted, so a probe cannot freeze them in
        place by refusing the reserve that would have cleaned them.
        """
        with self._locked():
            physical = self.inventory()
            outstanding = set()
            for path in self.root.glob('*.json'):
                row = json.loads(path.read_text())
                other = row['checkout']
                if (self.identity(row['pid']) != row['start'] and other not in physical
                        and self._absent(other, row['repo'])):
                    continue
                outstanding.add(other)
            occupied = physical | outstanding
            owner = self.identity(pid) is not None
            admitted = len(physical) < LIMIT and len(occupied) < LIMIT and owner
            if admitted:
                reason = 'room'
            elif not owner and len(physical) < LIMIT and len(occupied) < LIMIT:
                reason = 'no-owner'
            else:
                reason = 'held'
            return {
                'admitted': admitted,
                'reason': reason,
                'fingerprint': f'{len(physical)}:{len(outstanding)}:{"owner" if owner else "no-owner"}',
                'physical': len(physical),
                'outstanding': len(outstanding),
                'limit': LIMIT,
            }


def reserve(repo, checkout, pid=None):
    if enabled():
        try:
            Capacity(state_root(), _gem_inventory).reserve(repo, checkout, os.getpid() if pid is None else pid)
        except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
            raise CheckoutCapacityError(f'Gem checkout inventory unavailable: {error}') from error


def release(repo, checkout):
    if enabled():
        try:
            return Capacity(state_root(), _gem_inventory).release(repo, checkout)
        except (OSError, ValueError, KeyError, subprocess.SubprocessError, CheckoutCapacityError):
            return False  # The durable permit stays charged when readback fails.
    return False


def owned(repo, checkout, pid=None):
    if not enabled():
        return False
    repo, checkout = str(Path(repo).resolve()), str(Path(checkout).resolve())
    owner = os.getpid() if pid is None else pid
    capacity = Capacity(state_root(), _gem_inventory)
    try:
        row = json.loads(capacity._record_path(checkout).read_text())
        return all(row.get(key) == value for key, value in dict(
            repo=repo, checkout=checkout, pid=owner, start=_process_identity(owner)).items())
    except (OSError, ValueError):
        return False


def observe():
    physical = len(_gem_inventory())
    return dict(physical=physical, limit=LIMIT, held=physical >= LIMIT)


def observe_if_enabled() -> dict | None:
    if enabled():
        try:
            return observe()
        except (CheckoutCapacityError, OSError, ValueError):
            # A missing mount or unreadable inventory cannot establish recovery.
            pass
    return None


def claim_room(pid=None) -> dict | None:
    """Whether a lane may claim work that needs a new checkout.

    None when this host does not enforce the cap (not Gem, or a self-test): callers
    behave as before. A dict otherwise. Unreadable inventory is not admission —
    observe_if_enabled() returns None for both "not Gem" and "unreadable", and a
    claim must not treat those the same.
    """
    if not enabled():
        return None
    try:
        return Capacity(state_root(), _gem_inventory, _process_identity, _registered).probe(
            os.getpid() if pid is None else pid)
    except (CheckoutCapacityError, OSError, ValueError, KeyError, subprocess.SubprocessError):
        return {'admitted': False, 'reason': 'unreadable', 'fingerprint': None,
                'physical': None, 'outstanding': None, 'limit': LIMIT}


def overflow_alert(checkouts, previous):
    if checkouts is None:
        prior = previous or {}
        prior_alarm = (prior.get("alerts") or {}).get(OVERFLOW_KEY)
        issue = (prior.get("issues") or {}).get(OVERFLOW_KEY)
        if prior_alarm or (issue and issue.get("closedAt") is None):
            return prior_alarm or "checkout inventory unavailable after a reported overflow"
    elif checkouts["physical"] > checkouts["limit"]:
        return (f"{checkouts['physical']} mutable checkouts exceed the host cap of "
                f"{checkouts['limit']}; reconcile abandoned checkouts through the lane owner")
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('reserve', 'release', 'retire', 'observe'))
    parser.add_argument('repo', type=Path, nargs='?')
    parser.add_argument('checkout', type=Path, nargs='?')
    parser.add_argument('--pid', type=int)
    args = parser.parse_args()
    try:
        if args.action == 'observe':
            print(json.dumps(observe()))
        elif args.repo is None or args.checkout is None:
            parser.error('repo and checkout are required')
        elif args.action == 'reserve':
            reserve(args.repo, args.checkout, args.pid)
        elif args.action == 'release':
            release(args.repo, args.checkout)
        else:
            from checkout_recovery import retire
            removed, detail = retire(args.repo, args.checkout, args.pid)
            if not removed and os.path.lexists(args.checkout):
                parser.exit(75, f'Gem checkout cleanup held: {detail}\n')
    except (CheckoutCapacityError, OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        parser.exit(75, f'{error}\n')


if __name__ == '__main__':
    main()
