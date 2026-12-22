"""JOV-17787: claim permits, the checkout seat a claim takes from the claim scan to its run.

A claim admitted at a free checkout cap takes a claim permit atomically with the count of
directories, checkout permits and claim permits, under the checkout-capacity lock. Every
reserve() counts other live claim permits; only the claimed run's own checkout, named by its
issue, turns its claim permit into a checkout permit. Another checkout the same process makes
(a conflict pass, a sync) counts the permit like any other, so it cannot spend that seat.

Liveness is the owner's, as for checkout permits: a claim permit lives while its owning process
does (same boot, pid and start time) and until the owner gives it back. There is no clock, so
slow work between the scan and the run (a conflict pass, a fetch) never expires the seat; the
owner gives every permit back before it re-execs, and the run's end gives back an unused one.

Storage: claims.pending in the capacity directory, not *.json, so the permit readers
(reserve, release, adopt_interrupted, owned) never parse it and a rollback only stops honouring
it. A malformed file is set aside: directories and checkout permits still count, so admission
never passes the cap.
"""
import json
import os
import secrets
import tempfile
import time
from pathlib import Path

CLAIMS_FILE = 'claims.pending'
_CLAIMS: dict = {}  # issue -> claim-permit token, held only by the claiming process image


def boot_id():
    try:
        return Path('/proc/sys/kernel/random/boot_id').read_text().strip()
    except OSError:
        return ''


def valid(token, row):
    return (isinstance(token, str) and len(token) == 32 and isinstance(row, dict)
            and set(row) == {'issue', 'pid', 'start', 'boot', 'at'}
            and isinstance(row['issue'], str) and bool(row['issue'])
            and isinstance(row['pid'], int) and not isinstance(row['pid'], bool) and row['pid'] > 0
            and isinstance(row['start'], str) and isinstance(row['boot'], str)
            and isinstance(row['at'], (int, float)) and not isinstance(row['at'], bool))


def live(cap):
    """Under cap's lock: (live claim permits, rows as read, or None after a set-aside)."""
    path = cap.root / CLAIMS_FILE
    try:
        rows = json.loads(path.read_text()) if path.exists() else {}
        if not isinstance(rows, dict) or not all(valid(token, row) for token, row in rows.items()):
            raise ValueError('invalid claim permits')
    except (OSError, ValueError):
        os.replace(path, path.with_name(f'{CLAIMS_FILE}.corrupt-{int(time.time())}-{os.getpid()}'))
        return {}, None
    boot = boot_id()
    return {token: row for token, row in rows.items()
            if row['boot'] == boot and cap.identity(row['pid']) == row['start']}, rows


def write(cap, rows, loaded):
    if rows == loaded:
        return
    with tempfile.NamedTemporaryFile(mode='w', dir=cap.root, delete=False) as intent:
        json.dump(rows, intent, sort_keys=True)
        intent.flush()
        os.fsync(intent.fileno())
    os.replace(intent.name, cap.root / CLAIMS_FILE)
    cap._sync()


def occupancy(cap):
    with cap._locked():
        physical = cap.inventory()
        claims, loaded = live(cap)
        write(cap, claims, loaded)
        return len(physical | cap._permits(physical)) + len(claims)


def hold(cap, issue, pid, token, now):
    with cap._locked():
        physical = cap.inventory()
        claims, loaded = live(cap)
        others = {key: row for key, row in claims.items() if key != token}
        start = cap.identity(pid)
        if (start is None or any(row['issue'] == issue for row in others.values())  # another live owner's claim
                or len(physical | cap._permits(physical)) + len(others) >= cap.limit):
            write(cap, others, loaded)
            return False
        others[token] = {'issue': issue, 'pid': pid, 'start': start, 'boot': boot_id(), 'at': now}
        write(cap, others, loaded)
        return True


def drop(cap, token):
    with cap._locked():
        claims, loaded = live(cap)
        claims.pop(token, None)
        write(cap, claims, loaded)


def _capacity():
    import checkout_capacity
    return checkout_capacity.Capacity(checkout_capacity.state_root(), checkout_capacity._gem_inventory)


def _errors():
    import subprocess

    import checkout_capacity
    return (checkout_capacity.CheckoutCapacityError, OSError, ValueError, KeyError, subprocess.SubprocessError)


def hold_claim(identifier):
    """Take (or keep) this process's claim permit for the issue; False means the claim waits."""
    token = _CLAIMS.get(identifier) or secrets.token_hex(16)
    try:
        held = _capacity().hold_claim(identifier, os.getpid(), token, time.time())
    except _errors():
        return False  # an unreadable inventory holds the claim; the next scan tries again
    if held:
        _CLAIMS[identifier] = token
    return held


def local_claim_held(identifier):
    """For claim paths that always need a local checkout (labeled events, bindings): True when
    the cap leaves no seat, else the seat is now charged to this process's claim."""
    import checkout_capacity
    return checkout_capacity.enabled() and not hold_claim(identifier)


def release_claim(identifier):
    """Give back this process's claim permit for the issue. The token is kept when the write
    fails, so a later release (the run's end, the next re-exec) tries again. Never raises."""
    import checkout_capacity
    token = _CLAIMS.get(identifier)
    if not token:
        return False
    if checkout_capacity.enabled():
        try:
            _capacity().drop_claim(token)
        except _errors():
            return False
    _CLAIMS.pop(identifier, None)
    return True


def release_all(keep=None):
    for issue in list(_CLAIMS):
        if issue != keep:
            release_claim(issue)
