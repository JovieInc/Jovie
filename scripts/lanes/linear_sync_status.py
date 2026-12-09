"""Linear mirror/outbox status views for the HUD and doctor."""
from __future__ import annotations

import json
import time
from pathlib import Path

from linear_sync import (  # noqa: E402
    DEAD_AFTER,
    MIRROR,
    OUTBOX,
    OUTBOX_ALERT_S,
    STALE_ALERT_S,
    TEAMS,
    _claims,
    _outbox_path,
    _read,
    mirror_path,
    todo,
)


def _read_loose(path: Path) -> dict:
    try:
        data = json.loads(path.read_text())
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def status(state: Path, now: float | None = None) -> dict:
    now = time.time() if now is None else now
    mirrors = {}
    for team in TEAMS:
        data = _read(mirror_path(state, team), MIRROR)
        synced = data.get("syncedAt")
        mirrors[team] = {"rows": len(data.get("issues") or {}), "todo": len(todo(state, team)),
                         "ageS": round(now - synced) if type(synced) in (int, float) else None,
                         "filling": bool((data.get("resume") or {}).get("fill")) or not data.get("cursor")}
    outbox = _read(_outbox_path(state), OUTBOX)
    entries = outbox.get("entries") or []
    oldest = min((entry.get("enqueuedAt") or now for entry in entries), default=None)
    claims = _claims(state)
    backlog = {}
    for team in TEAMS:
        row = _read_loose(Path(state) / "refill" / f"{team}.json")
        if row:
            backlog[team] = {key: row.get(key) for key in ("todo", "target", "backlog", "ready", "readyAgeDaysP50",
                                                           "readyAgeDaysP95", "deficitSince", "alarm", "at")}
    return {"mirror": mirrors, "backlog": backlog,
            "outbox": {"depth": len(entries), "oldestAgeS": round(now - oldest) if oldest else None,
                       "dead": len(outbox.get("dead") or [])},
            "claims": {"active": sum(1 for row in claims.values() if row.get("status") == "active"),
                       "superseded": sum(1 for row in claims.values() if row.get("status") == "superseded")}}


def alerts(view: dict) -> dict[str, str]:
    found = {}
    for team, row in (view.get("mirror") or {}).items():
        if row.get("ageS") is not None and row["ageS"] > STALE_ALERT_S:
            found[f"linear-mirror-stale:{team}"] = (f"Linear mirror {team} last synced {row['ageS'] // 3600}h ago; "
                                                    "dispatch continues from it")
    for team, row in (view.get("backlog") or {}).items():
        if row.get("alarm"):
            found[f"backlog-ready-idle:{team}"] = (f"{team}: {row.get('ready')} agent-ready in Backlog while Todo is "
                                                   f"{row.get('todo')} of {row.get('target')} since the deficit opened")
    outbox = view.get("outbox") or {}
    if (outbox.get("oldestAgeS") or 0) > OUTBOX_ALERT_S:
        found["linear-outbox-stale"] = (f"Linear outbox: {outbox['depth']} writes waiting, "
                                        f"oldest {outbox['oldestAgeS'] // 60}m")
    if outbox.get("dead"):
        found["linear-outbox-dead"] = f"Linear outbox: {outbox['dead']} writes dead-lettered after {DEAD_AFTER} attempts"
    return found