"""External agent claims on Linear issues: `<state>/fleet-claims/<IDENT>.json` leases with ttl.

Split out of fleet_ledger.py (size-500); fleet_ledger re-exports these names and owns the CLI
(`claim` / `heartbeat` / `release`). Mirrored by scripts/formal/models/fleet-lease.tla.ts.
"""
from __future__ import annotations

import fcntl
import json
import os
import sys
import time
import uuid
from pathlib import Path

sys.path[:0] = [p for p in [str(Path(__file__).resolve().parent)] if p not in sys.path]  # sibling module of the release
from atomic_state import atomic_write_text  # noqa: E402

EXTERNAL_TTL_S = 30 * 60         # default external claim ttl; renewed by `heartbeat`


def _json(path: Path, default):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return default


def external_dir(state: Path) -> Path:
    return state / "fleet-claims"


def _claim_lock(path: Path):
    """The claim's stable sidecar lock (`<IDENT>.json.lock`, never unlinked). claim, heartbeat
    and release all take it; the data file itself is only ever atomically replaced or unlinked.
    Locking the data inode let two claimers lock two inodes once a heartbeat renamed a new one in,
    and a claim land in a file a release had just unlinked (fleet-lease.tla.ts)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    handle = os.fdopen(os.open(f"{path}.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600), "rb+")
    fcntl.flock(handle, fcntl.LOCK_EX)  # short critical section: read-check-write only
    return handle


def _live(held: dict, now: float, ttl_s: float = EXTERNAL_TTL_S) -> bool:
    return bool(held) and now - held.get("heartbeatAt", 0) < held.get("ttlS", ttl_s)


def _token_ok(held: dict, agent: str, token: str | None) -> bool:
    """The caller is the holder: same agent and, when it passes one, the same epoch token.
    Without a token the agent name is the identity (the documented pre-token CLI contract)."""
    return held.get("agent") == agent and (token is None or held.get("token") == token)


def external_claim(state: Path, ident: str, agent: str, note: str = "", ttl_s: int = EXTERNAL_TTL_S,
                   now: float | None = None, token: str | None = None) -> str | None:
    """Take `ident` for a non-lane agent: its epoch token, or None if another holder's claim is
    unexpired. Pass the token to heartbeat and release so a session whose lease lapsed can never
    renew or drop a successor's claim. A same-agent claim while live refreshes it and returns the
    current token (with `token`, only the matching one); a claim after expiry starts a new epoch."""
    now = time.time() if now is None else now
    path = external_dir(state) / f"{ident}.json"
    with _claim_lock(path):
        held = _json(path, {})
        held = held if isinstance(held, dict) else {}
        live = _live(held, now, ttl_s)
        if live and not _token_ok(held, agent, token):
            return None
        refresh = live and held.get("token")
        epoch = int(held.get("epoch") or 0) + (0 if refresh else 1)
        current = held["token"] if refresh else f"{epoch}-{uuid.uuid4().hex[:12]}"
        atomic_write_text(path, json.dumps({"ident": ident, "agent": agent, "note": note, "ttlS": ttl_s,
                                            "claimedAt": held.get("claimedAt", now) if refresh else now,
                                            "heartbeatAt": now, "epoch": epoch, "token": current}))
    return current


def external_heartbeat(state: Path, ident: str, agent: str, now: float | None = None,
                       token: str | None = None) -> bool:
    """Renew the caller's own unexpired claim. An expired claim is not revived: lanes may already
    have taken the issue, so the agent re-claims (and gets a new epoch) instead."""
    now = time.time() if now is None else now
    path = external_dir(state) / f"{ident}.json"
    with _claim_lock(path):
        held = _json(path, {})
        if not isinstance(held, dict) or not _live(held, now) or not _token_ok(held, agent, token):
            return False
        held["heartbeatAt"] = now
        atomic_write_text(path, json.dumps(held))
    return True


def external_release(state: Path, ident: str, agent: str, token: str | None = None) -> bool:
    path = external_dir(state) / f"{ident}.json"
    with _claim_lock(path):
        held = _json(path, {})
        if not isinstance(held, dict) or not _token_ok(held, agent, token):
            return False
        path.unlink(missing_ok=True)
    return True


def external_active(state: Path, ident: str, now: float | None = None) -> dict | None:
    """The unexpired external claim on `ident`, or None. What lanes/agents check before starting."""
    now = time.time() if now is None else now
    held = _json(external_dir(state) / f"{ident}.json", {})
    if held and now - held.get("heartbeatAt", 0) < held.get("ttlS", EXTERNAL_TTL_S):
        return held
    return None
