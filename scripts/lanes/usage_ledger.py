"""Usage-ledger load/append for lanes writers and read models (JOV-13050 / JOV-16313)."""
from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

try:
    from scripts.lanes.atomic_state import atomic_write_text
    from scripts.lanes.codex_terminal import terminal_context
except ModuleNotFoundError:
    from atomic_state import atomic_write_text
    from codex_terminal import terminal_context

LEDGER_SCHEMA = "jovie.usage-ledger/v1"
EVENT_SCHEMA = "jovie.usage-limit-event/v1"
CODEX_PROVIDER = "codex"
DEFAULT_CODEX_POOL = "chatgpt-included"
_SECRET = re.compile(
    r"(?:sk-[A-Za-z0-9]{10,}|eyJ[A-Za-z0-9._-]{20,}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})"
)
_ID = re.compile(r"^[a-z][a-z0-9-]{0,63}$")


def _parse_iso(value: str | None) -> float | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return stamp.timestamp() if stamp.tzinfo is not None else None
    except ValueError:
        return None


def _iso_seconds(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _sanitize_receipt(text: str) -> dict[str, str]:
    body = _SECRET.sub("[redacted]", text)[-4096:]
    return {"kind": "text", "body": body}


def _empty_ledger() -> dict:
    return {"schema": LEDGER_SCHEMA, "events": [], "planSnapshots": {}, "grants": [],
            "scheduledResets": [], "refreshInFlight": {}, "indexes": {"eventKeys": {}}}


def load(path: Path | str) -> dict:
    target = Path(path)
    try:
        data = json.loads(target.read_text())
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) and data.get("schema") == LEDGER_SCHEMA else {}


def save(path: Path | str, ledger: dict) -> None:
    atomic_write_text(Path(path), json.dumps(ledger, sort_keys=True))


def _usage_event_key(event: dict) -> str:
    tail = event.get("providerEventId") or "observation"
    return f"{event['provider']}:{event['accountId']}:{event['pool']}:{tail}"


def append_usage_event(ledger: dict, event: dict) -> tuple[dict, bool, bool]:
    base = ledger if ledger.get("schema") == LEDGER_SCHEMA else _empty_ledger()
    if event.get("schema") != EVENT_SCHEMA:
        raise ValueError(f"schema must be {EVENT_SCHEMA}")
    for key in ("provider", "accountId", "pool"):
        if not _ID.match(str(event.get(key) or "")):
            raise ValueError(f"{key} required")
    if _parse_iso(event.get("observedAt")) is None:
        raise ValueError("observedAt required")
    if event.get("source", {}).get("receipt") is None:
        raise ValueError("source.receipt required")
    idempotency = event.get("idempotencyKey") or _usage_event_key(event)
    indexes = dict(base.get("indexes") or {})
    keys = dict((indexes.get("eventKeys") or {}))
    if idempotency in keys:
        return base, False, True
    row = {**event, "idempotencyKey": idempotency,
           "recordedAt": _iso_seconds(datetime.now(timezone.utc).timestamp()),
           "source": {**event["source"], "receipt": event["source"]["receipt"]}}
    next_ledger = json.loads(json.dumps(base))
    next_ledger["events"] = [*next_ledger.get("events", []), row]
    next_ledger["indexes"] = {**indexes, "eventKeys": {**keys, idempotency: row["recordedAt"]}}
    return next_ledger, True, False


def codex_limit_event(
    account_id: str,
    output: str,
    kind: str,
    now: float,
    until: float | None,
) -> dict | None:
    if kind not in ("limit", "rate", "auth"):
        return None
    if not _ID.match(account_id):
        return None
    condition = {"limit": "exhausted", "rate": "throttling", "auth": "auth_mismatch"}[kind]
    closing = terminal_context(output)
    observed_at = _iso_seconds(now)
    resets_at = _iso_seconds(until) if until is not None else None
    provider_event_id = hashlib.sha256(f"{observed_at}\0{closing[:512]}".encode()).hexdigest()[:32]
    return {
        "schema": EVENT_SCHEMA,
        "provider": CODEX_PROVIDER,
        "accountId": account_id,
        "pool": DEFAULT_CODEX_POOL,
        "providerEventId": provider_event_id,
        "condition": condition,
        "limitScope": "included-usage",
        "remaining": {"unit": "percent", "value": None},
        "observedAt": observed_at,
        "resetsAt": resets_at,
        "resetTimezone": "UTC",
        "source": {
            "channel": "codex-cli-terminal",
            "reconciliation": "terminal",
            "receipt": _sanitize_receipt(closing),
        },
    }


def ledger_path(state_dir: Path | str) -> Path:
    return Path(state_dir) / "usage-ledger.json"


def record_codex_terminal_limit(
    state_dir: Path | str,
    account_id: str,
    output: str,
    kind: str,
    now: float,
    until: float | None,
) -> bool:
    """Production writer entry: append one terminal limit observation; idempotent replay."""
    event = codex_limit_event(account_id, output, kind, now, until)
    if event is None:
        return False
    path = ledger_path(state_dir)
    ledger = load(path) if path.exists() else _empty_ledger()
    next_ledger, applied, _duplicate = append_usage_event(ledger, event)
    if applied:
        save(path, next_ledger)
    return applied


def _latest_event(ledger: dict, provider: str, account_id: str, pool: str) -> dict | None:
    latest, latest_at = None, -1.0
    for event in ledger.get("events") or []:
        if not isinstance(event, dict):
            continue
        if event.get("provider") != provider or event.get("accountId") != account_id or event.get("pool") != pool:
            continue
        at = _parse_iso(event.get("observedAt")) or 0.0
        if at >= latest_at:
            latest_at = at
            latest = event
    return latest


def pool_state(
    ledger: dict,
    provider: str,
    account_id: str,
    pool: str,
    *,
    now: float | None = None,
    max_age_s: float = 3600.0,
) -> dict[str, Any]:
    """Mirror the JS readPoolState contract for lane consumers."""
    now = datetime.now(timezone.utc).timestamp() if now is None else now
    event = _latest_event(ledger, provider, account_id, pool)
    observed_at = event.get("observedAt") if event else None
    observed = _parse_iso(observed_at)
    age = None if observed is None else max(0.0, now - observed)
    fresh = age is not None and age <= max_age_s
    remaining = None
    if event and isinstance(event.get("remaining"), dict):
        remaining = event["remaining"].get("value")
    condition = (event or {}).get("condition") or "unknown"
    if condition == "recovered":
        condition = "available"
    plan_key = f"{provider}/{account_id}"
    plan_snap = (ledger.get("planSnapshots") or {}).get(plan_key)
    return {
        "provider": provider,
        "accountId": account_id,
        "pool": pool,
        "condition": condition,
        "remaining": remaining,
        "observedAt": observed_at,
        "freshness": "fresh" if fresh else ("stale" if observed_at else "unknown"),
        "resetsAt": (event or {}).get("resetsAt"),
        "limitScope": (event or {}).get("limitScope"),
        "plan": (plan_snap or {}).get("tier") if plan_snap else None,
        "source": ((event or {}).get("source") or {}).get("channel"),
        "latestEventIdempotencyKey": (event or {}).get("idempotencyKey"),
    }


def project_ovie_pools(ledger: dict, *, now: float | None = None) -> dict[str, Any]:
    """Read-only projection aligned with scripts/lib/usage-ledger.mjs."""
    now = datetime.now(timezone.utc).timestamp() if now is None else now
    keys: set[tuple[str, str, str]] = set()
    for event in ledger.get("events") or []:
        if not isinstance(event, dict):
            continue
        keys.add((event.get("provider", ""), event.get("accountId", ""), event.get("pool", "")))
    pools = []
    for provider, account_id, pool in sorted(keys):
        if not provider or not account_id or not pool:
            continue
        state = pool_state(ledger, provider, account_id, pool, now=now)
        pools.append(
            {
                "provider": provider,
                "accountId": account_id,
                "pool": pool,
                "condition": state["condition"],
                "remaining": state["remaining"],
                "plan": state.get("plan"),
                "limitScope": state.get("limitScope"),
                "resetsAt": state.get("resetsAt"),
                "observedAt": state["observedAt"],
                "freshness": state["freshness"],
                "source": state.get("source"),
            }
        )
    return {
        "schema": "jovie.usage-ledger-ovie-projection/v1",
        "generatedAt": _iso_seconds(now),
        "pools": pools,
        "controls": "read-only",
        "sourceLedger": LEDGER_SCHEMA,
    }