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
import time

import claim_permits
from claim_permits import CLAIMS_FILE, _CLAIMS, hold_claim, local_claim_held, release_claim  # noqa: F401

LIMIT = 10
CLOUD_BASE_READ_TIMEOUT_S = 10  # bounded; read before claim.lock, never under it
SCANNED_BASE_MAX_AGE_S = 120  # the claimed run's route() reuses the base its admission read
_SCANNED_BASE: dict = {}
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

    def _permits(self, physical):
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
        return outstanding

    limit = property(lambda self: LIMIT)

    def occupancy(self, now=None):
        """Directories, live checkout permits and live claim permits: what admission must count."""
        return claim_permits.occupancy(self)

    def hold_claim(self, issue, pid, token, now):
        """Charge one checkout seat for a claim at admission, atomically with the count."""
        return claim_permits.hold(self, issue, pid, token, now)

    def drop_claim(self, token, now=None):
        claim_permits.drop(self, token)

    def reserve(self, repo, checkout, pid, own=None):
        repo, checkout = str(Path(repo).resolve()), str(Path(checkout).resolve())
        with self._locked():
            physical = self.inventory()
            if len(physical) >= LIMIT:
                raise CheckoutCapacityError(f'Gem checkout cap held: {len(physical)}/{LIMIT} directories')
            outstanding = self._permits(physical)
            if checkout in physical | outstanding or os.path.lexists(checkout):
                raise CheckoutCapacityError('Gem checkout path is already occupied')
            claims, loaded = claim_permits.live(self)
            mine = own if own in claims else None  # this run's own claim permit is the seat it uses
            if len(physical | outstanding) + len(claims) - (mine is not None) >= LIMIT:
                claim_permits.write(self, claims, loaded)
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
            claims.pop(mine, None)  # after the permit: a crash between leaves a dead owner's claim
            try:
                claim_permits.write(self, claims, loaded)
            except OSError:
                return False  # the permit stands; the claim's owner keeps its token and drops it later
            return mine is not None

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


def reserve(repo, checkout, pid=None, claim=None):
    """Reserve a checkout permit. `claim` names the issue whose claim permit this checkout is: only
    that run's own checkout spends the seat its claim took (JOV-17787); any other reserve counts it."""
    if enabled():
        own = _CLAIMS.get(claim) if claim and pid is None else None
        try:
            spent = Capacity(state_root(), _gem_inventory).reserve(repo, checkout, os.getpid() if pid is None else pid, own)
        except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
            raise CheckoutCapacityError(f'Gem checkout inventory unavailable: {error}') from error
        if spent:
            _CLAIMS.pop(claim, None)  # consumed by the permit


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


def claim_held(issue, capacity) -> bool:
    """JOV-17787: no new claim while the host checkout cap is held, so a worker does not claim,
    fail disk-held and hand the issue back every pass. Work the cloud lane will really take still
    claims, and its cloud slot is reserved here; an unknown inventory claims as before and
    reserve() stays the fail-closed gate."""
    if not isinstance(capacity, dict):
        return False
    if capacity.get('held') is not True and (not enabled() or hold_claim(issue.identifier)):
        return False  # the checkout seat is charged (or the cap is not enforced on this host)
    return not _cloud_takes(issue, time.time(), capacity)


def _cloud_takes(issue, now, scan) -> bool:
    """The ledger-only part of cloud_lane_dispatch.execution_gate and cloud_lane.route, in their
    order: True when the claimed run ends in the cloud (pending, held or retained), False when
    route() would fall back to a local checkout. The network base read is claim_scan()'s."""
    import cloud_lane
    if not cloud_lane.enabled():
        return False
    if cloud_lane.live_claim(issue.identifier) is not None:
        return True  # the run returns the retained cloud disposition, never a checkout
    import epics
    if epics.is_epic(issue):
        return False  # execute_claimed_issue sends an epic without a live cloud claim to run_epic, a local checkout
    text = f"{issue.title}\n{issue.description or ''}"
    if not cloud_lane.eligible(issue.labels, text)[0] or not cloud_lane.command('codex', 'x'):
        return False  # route() answers gem: not eligible or provider-unconfigured
    try:
        events = cloud_lane.read()
    except (ValueError, OSError):
        return True  # route() holds on an unreadable ledger
    if any(e.get('issue') == issue.identifier and e['stage'] != 'limit' for e in events):
        return True  # route() holds: already submitted
    # route() also reads main's commit over the network and answers gem when it cannot.
    # claim_scan() read it before claim.lock; missing or unreadable is unknown, so the claim waits.
    base = scan.get('_cloudMainSha')
    if base is None:
        return False
    # The slot is charged now, atomically with the admission check (concurrency, daily cap,
    # backoff), so no other route() can fill it before this claim routes (cloud_lane_reservation).
    import cloud_lane_reservation
    return cloud_lane_reservation.reserve(issue.identifier, 'codex', base, now) in ('ok', 'held')


def keep_reservation(identifier):
    """After a claim scan: give back every cloud slot this process reserved but did not claim."""
    import cloud_lane_reservation
    for issue in list(cloud_lane_reservation._MINE):
        if issue != identifier:
            cloud_lane_reservation.release(issue)
    claim_permits.release_all(identifier)


def claim_scan(observe=None):
    """The checkout cap for one claim scan, read before claim.lock is taken. At a held cap with a
    configured cloud lane it also reads main's commit once, bounded, so no network read ever runs
    under claim.lock (the lane rule for optional evidence) and an outage holds the claim."""
    _SCANNED_BASE.clear()  # each scan stands alone: no earlier scan's base outlives it
    capacity = (observe or observe_if_enabled)()
    if observe is None and isinstance(capacity, dict) and capacity.get('held') is False:
        try:  # directories alone miss permits and claim permits not yet turned into directories
            occupied = Capacity(state_root(), _gem_inventory).occupancy(time.time())
            capacity.update(occupied=occupied, held=occupied >= LIMIT)
        except (CheckoutCapacityError, OSError, ValueError, KeyError, subprocess.SubprocessError):
            pass  # claim_held() takes the claim permit under the lock and refuses then
    if not isinstance(capacity, dict) or capacity.get('held') is not True:
        return capacity
    import cloud_lane
    if cloud_lane.enabled() and cloud_lane.command('codex', 'x'):
        try:
            capacity['_cloudMainSha'] = cloud_lane.ls_remote_main(cloud_lane.DEFAULT_PUSH_URL, run_git=lambda args: subprocess.run(
                args, capture_output=True, text=True, timeout=CLOUD_BASE_READ_TIMEOUT_S, check=False))
        except (OSError, subprocess.SubprocessError):
            capacity['_cloudMainSha'] = None
        if capacity['_cloudMainSha']:
            _SCANNED_BASE.update(sha=capacity['_cloudMainSha'], at=time.monotonic())
    return capacity


def scanned_main_sha():
    """The main commit this process's last claim scan admitted on, while fresh, else None.

    route() would otherwise read main again, and a read that fails after the scan's succeeded
    answers gem: at a held cap that run needs the refused checkout, so each flapping pass would
    claim and hand back the same issue. Only a scan at a held cap with a readable base sets it."""
    at = _SCANNED_BASE.get('at')
    if at is None or time.monotonic() - at > SCANNED_BASE_MAX_AGE_S:
        return None
    return _SCANNED_BASE.get('sha')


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
