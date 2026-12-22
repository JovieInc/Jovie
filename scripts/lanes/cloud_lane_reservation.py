"""JOV-17787: a fenced cloud-slot reservation, from the claim scan to route().

At a held checkout cap a claim is admitted only when the cloud lane will take it. Without a
reservation another worker's route() can fill the last cloud slot between that admission and
this claim's own route(), which then answers gem and hands the issue back, and slot churn can
repeat that. A reservation charges the slot at admission, atomically with the admission check,
so no other route() on this host can take it until the owner routes, releases it, dies or the
reservation expires.

Storage: a JSON object beside the ledger (``<ledger>.reservations``), replaced atomically and
only under the ledger's own lock. The append-only ledger keeps its schema and stays the only
record of submissions, so no ledger reader sees a reservation, and code that predates this
module (a rollback) only stops honouring them. Overfill is impossible either way: route()
still admits on the ledger under the same lock, and a reservation only ever lowers what it sees.

Fencing: each reservation carries a random token that only the reserving process image holds
(``_MINE``) plus that process's identity (host, boot id, pid, /proc start time). Only the
holder of the token consumes or releases it. Another process counts it while its owner lives (as
checkout permits do: no clock, so slow work between the scan and route() never frees the seat),
until the owner gives it back (it does before every re-exec), or until the ledger shows the issue
submitted (a crash between the submit row and the sidecar write). ``TTL_S`` bounds only how old a
base route() prefers, and a reservation on another host, whose processes cannot be seen.
"""
from __future__ import annotations

import fcntl
import json
import os
import secrets
import socket
import sys
import time
from contextlib import contextmanager
from pathlib import Path

from cloud_lane_state import HEX40, _valid_at, admit, ledger_path, read

TTL_S = 600  # the admission's base is preferred while this fresh; also bounds other hosts' rows
HOST = socket.gethostname().split('.')[0]
TOKEN_HEX = 32
_MINE: dict = {}  # issue -> token, held only by the reserving process image


def sidecar(path=None) -> Path:
    path = Path(path or ledger_path())
    return path.with_name(path.name + ".reservations")


@contextmanager
def ledger_lock(path=None):
    """The ledger's own lock (route() and _fence take the same file)."""
    path = Path(path or ledger_path())
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.with_suffix(path.suffix + ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def _boot_id():
    try:
        return Path("/proc/sys/kernel/random/boot_id").read_text().strip()
    except OSError:
        return ""


def _start(pid):
    try:
        return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[19]
    except (OSError, IndexError):
        return None


def owner():
    pid = os.getpid()
    return {"host": HOST, "boot": _boot_id(), "pid": pid, "start": _start(pid) or ""}


def _valid(issue, row):
    if not isinstance(issue, str) or not issue or not isinstance(row, dict):
        return False
    if set(row) != {"token", "provider", "host", "boot", "pid", "start", "at", "expiresAt", "baseSha"}:
        return False
    if not (isinstance(row["token"], str) and len(row["token"]) == TOKEN_HEX
            and all(ch in "0123456789abcdef" for ch in row["token"])):
        return False
    if not all(isinstance(row[key], str) for key in ("provider", "host", "boot", "start")):
        return False
    if not row["provider"] or not row["host"]:
        return False
    if not isinstance(row["pid"], int) or isinstance(row["pid"], bool) or row["pid"] <= 0:
        return False
    if not (_valid_at(row["at"]) and _valid_at(row["expiresAt"]) and row["expiresAt"] > row["at"]):
        return False
    return isinstance(row["baseSha"], str) and bool(HEX40.fullmatch(row["baseSha"]))


def load(path=None) -> dict:
    """Strict: a malformed sidecar raises."""
    target = sidecar(path)
    if not target.exists():
        return {}
    rows = json.loads(target.read_text())
    if not isinstance(rows, dict) or not all(_valid(issue, row) for issue, row in rows.items()):
        raise ValueError("invalid cloud reservation sidecar")
    return rows


def _load_or_quarantine(path):
    """Under the ledger lock. A malformed sidecar is set aside, not trusted and not left to block
    every later admission: losing reservations only costs their owners priority, never overfill."""
    try:
        return load(path)
    except (ValueError, OSError) as error:
        target = sidecar(path)
        if target.exists():
            aside = target.with_name(f"{target.name}.corrupt-{int(time.time())}-{os.getpid()}")
            os.replace(target, aside)
            print(f"cloud reservation sidecar unreadable ({type(error).__name__}); set aside as "
                  f"{aside.name}", file=sys.stderr)
        return {}


def _write(path, rows, loaded=None):
    if loaded is not None and rows == loaded:
        return  # unchanged: no rewrite on every refused admission
    target = sidecar(path)
    tmp = target.with_name(f"{target.name}.tmp-{os.getpid()}")
    with tmp.open("w") as handle:
        handle.write(json.dumps(rows, sort_keys=True))
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(tmp, target)
    directory = os.open(target.parent, os.O_RDONLY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


def _owner_alive(row, now, boot=None, start=None):
    if row["host"] != HOST:
        return now < row["expiresAt"]  # cannot see that host's processes: honoured until it expires
    if row["boot"] != (boot if boot is not None else _boot_id()):
        return False
    return (start or _start)(row["pid"]) == row["start"]


def _consumed(issue, events):
    return any(e.get("issue") == issue and e["stage"] != "limit" for e in events)


def live(rows, events, now, *, boot=None, start=None) -> dict:
    """The reservations that still hold a slot."""
    return {issue: row for issue, row in rows.items()
            if not _consumed(issue, events) and _owner_alive(row, now, boot, start)}


def charged(events, rows):
    """The ledger plus one admission-shaped row per live reservation, for admit()."""
    return list(events) + [{"issue": issue, "provider": row["provider"], "stage": "submitted",
                            "at": row["at"]} for issue, row in rows.items()]


def mine(issue, rows):
    token = _MINE.get(issue)
    row = rows.get(issue)
    return row if token and row and secrets.compare_digest(row["token"], token) else None


def reserve(issue, provider, base, now, path=None, *, start=None):
    """Under the ledger lock: charge one slot for this issue when the ledger-only checks pass.

    Returns "ok", "held" (already submitted or the ledger is unreadable: route() holds, so no
    slot is needed), "reserved-elsewhere", or admit()'s refusal ("concurrency", "daily-cap",
    "backoff", "unknown-provider"). Re-reserving one's own live reservation renews it."""
    if not (isinstance(base, str) and HEX40.fullmatch(base)):
        return "base-unreadable"
    with ledger_lock(path):
        try:
            events = read(path)
        except (ValueError, OSError):
            return "held"
        if _consumed(issue, events):
            return "held"
        loaded = _load_or_quarantine(path)
        rows = live(loaded, events, now, start=start)
        own = mine(issue, rows)
        if issue in rows and own is None:
            _write(path, rows, loaded)
            return "reserved-elsewhere"
        others = {key: row for key, row in rows.items() if key != issue}
        ok, why = admit(provider, now, charged(events, others))
        if not ok:
            if own is not None:
                others[issue] = own  # an admission refusal never drops a slot already held
            _write(path, others, loaded)
            return why
        token = own["token"] if own else secrets.token_hex(TOKEN_HEX // 2)
        others[issue] = {"token": token, "provider": provider, "at": now, "expiresAt": now + TTL_S,
                         "baseSha": base, **owner()}
        _write(path, others)
        _MINE[issue] = token
        return "ok"


def base_for(issue, now, path=None, *, any_age=False):
    """The base this process's own reservation was admitted on while fresh (or at any age, the
    fallback when main cannot be read again), else None. Read only."""
    try:
        row = mine(issue, load(path))
    except (ValueError, OSError):
        return None
    return row["baseSha"] if row and (any_age or now < row["expiresAt"]) else None


def under_lock(issue, events, now, path):
    """route()'s view under the ledger lock: (own live reservation or None, live others).

    Expired, dead and consumed rows are dropped from the sidecar here; a reservation another
    owner holds for this same issue is returned as "elsewhere" so route() can hold instead of
    running a second copy."""
    loaded = _load_or_quarantine(path)
    rows = live(loaded, events, now)
    own = mine(issue, rows)
    others = {key: row for key, row in rows.items() if key != issue}
    elsewhere = issue in rows and own is None
    return own, others, elsewhere, (rows, loaded)


def drop(issue, view, path):
    """Under the ledger lock: remove this process's own reservation for the issue, and write back
    the rows under_lock() dropped as expired, dead or consumed."""
    rows, loaded = view
    if mine(issue, rows) is not None:
        rows = {key: row for key, row in rows.items() if key != issue}
    _write(path, rows, loaded)
    _MINE.pop(issue, None)


def release(issue, path=None):
    """Give back this process's own reservation, if any. Idempotent; never raises."""
    if issue not in _MINE:
        return False
    try:
        with ledger_lock(path):
            try:
                rows = load(path)
            except (ValueError, OSError):
                rows = None
            if rows is not None and mine(issue, rows) is not None:
                _write(path, {key: row for key, row in rows.items() if key != issue})
    except OSError:
        return False  # the token stays, so the run's end or the next re-exec tries again
    _MINE.pop(issue, None)
    return True
