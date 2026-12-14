"""Claim-key admission, live-seat budgets, and doctor signals (JOV-17144)."""
from __future__ import annotations

import json
import time
from pathlib import Path

import binding_refill
import lane_claim_key as lck
import linear_sync
import work_lane

MARKETING = "marketing"
DESIGN = "design"
LIVE_DEPTH_SUBS = frozenset({MARKETING, DESIGN})
TODO_WAIT_S = 2 * 3600
PUBLICATION_LOG = "pr-open.jsonl"
ALERT_KEY = "claim-admission"


def live_idle_seats(state: Path) -> int:
    """Idle intake seats across lanes (minimum one so math stays finite)."""
    try:
        data = json.loads((state / binding_refill.SEATS_FILE).read_text())
        lanes = data.get("lanes") or {}
    except (OSError, ValueError):
        return 1
    idle = 0
    for row in lanes.values():
        if not isinstance(row, dict):
            continue
        intake = int(row.get("intakeEffective") or row.get("effective") or 0)
        running = int(row.get("running") or 0)
        idle += max(0, intake - running)
    return max(1, idle)


def sub_lane_budget(state: Path, sub: str, depths: dict[str, int]) -> int:
    if sub in LIVE_DEPTH_SUBS:
        return live_idle_seats(state)
    return int(depths.get(sub) or 0)


def active_holders(rows: list[dict], *, now: float, claims: dict | None = None) -> dict[str, str]:
    """Map claim key -> identifier currently owning it (Todo, In Progress, or active claim)."""
    claims = claims or {}
    holders: dict[str, str] = {}
    for row in rows:
        ident = str(row.get("identifier") or "")
        state = str(row.get("state") or "")
        if state not in ("Todo", "In Progress"):
            continue
        key = lck.issue_claim_key(row)
        claim = claims.get(row.get("id") or "") or {}
        if state == "In Progress" or claim.get("status") == "active":
            holders[key] = ident
        elif state == "Todo" and key not in holders:
            holders[key] = ident
    return holders


def holder_free(key: str, ident: str, holders: dict[str, str]) -> bool:
    owner = holders.get(key)
    return owner is None or owner == ident


def parse_publication_log(state: Path, now: float, window_s: int = 86400) -> list[dict]:
    path = state / PUBLICATION_LOG
    try:
        lines = path.read_text().splitlines()
    except OSError:
        return []
    out = []
    for line in lines[-400:]:
        try:
            row = json.loads(line)
        except ValueError:
            continue
        at = row.get("at")
        stamp = _epoch(at) if isinstance(at, str) else float(at or 0)
        if stamp and now - stamp <= window_s:
            out.append(row)
    return out


def count_cap_publications(rows: list[dict]) -> list[dict]:
    return [row for row in rows if row.get("cmd") == "wip-admission" and row.get("allowed") is False
            and row.get("reason") == "wip-cap" and lck.is_marketing_surface_path(str(row.get("claimKeyPath") or ""))]


def observe(state: Path, now: float | None = None) -> dict:
    now = time.time() if now is None else now
    state = Path(state)
    mirror_rows = []
    for path in sorted((state / "linear").glob("*-mirror.json")):
        try:
            mirror_rows.extend((json.loads(path.read_text()).get("issues") or {}).values())
        except (OSError, ValueError):
            continue
    todo_rows = [row for row in mirror_rows if row.get("state") == "Todo"]
    claims = linear_sync._claims(state)
    holders = active_holders(mirror_rows, now=now, claims=claims)
    idle = live_idle_seats(state)
    stale = []
    for row in todo_rows:
        key = lck.issue_claim_key(row)
        if not key.startswith("marketing:"):
            continue
        if holder_free(key, row.get("identifier", ""), holders):
            updated = _epoch(row.get("updatedAt"))
            if updated is not None and now - updated >= TODO_WAIT_S:
                stale.append({"identifier": row["identifier"], "claimKey": key,
                              "hours": round((now - updated) / 3600, 2)})
    pubs = parse_publication_log(state, now)
    return {"idleSeats": idle, "holders": holders, "staleTodoNoHolder": stale,
            "countCapPublications": count_cap_publications(pubs)}


def doctor_observation(state: Path, now: float) -> dict:
    return {"claimAdmission": observe(state, now)}


def doctor_judge(obs: dict) -> dict[str, str]:
    return alerts(obs.get("claimAdmission") or {})


def alerts(block: dict) -> dict[str, str]:
    parts = []
    stale = block.get("staleTodoNoHolder") or []
    idle = int(block.get("idleSeats") or 0)
    if stale and idle > 0:
        sample = ", ".join(f"{row['identifier']} ({row['claimKey']}, {row['hours']}h)"
                           for row in stale[:6])
        extra = f" (+{len(stale) - 6} more)" if len(stale) > 6 else ""
        parts.append(f"{len(stale)} Todo issue(s) waited >2h with a free claim key while {idle} seat(s) idle: {sample}{extra}")
    caps = block.get("countCapPublications") or []
    if caps:
        parts.append(f"{len(caps)} marketing publication(s) refused by producer wip-cap without a same claim-key conflict")
    if not parts:
        return {}
    return {ALERT_KEY: "; ".join(parts)}


def _epoch(stamp) -> float | None:
    if isinstance(stamp, (int, float)) and not isinstance(stamp, bool):
        return float(stamp)
    try:
        from datetime import datetime, timezone
        return datetime.fromisoformat(str(stamp).replace("Z", "+00:00")).astimezone(timezone.utc).timestamp()
    except (TypeError, ValueError):
        return None