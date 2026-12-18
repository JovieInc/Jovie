"""Shipping-SLO snapshot: fetched, and read for age (TIM-278 / TIM-273).

`docs/metrics/shipping-slo-latest.json` is written daily by
`.github/workflows/shipping-slo.yml` and embedded verbatim in the lanes status
gist as its `slo` block. A cancelled collector writes nothing, so the previous
file keeps reporting as if it were today's data.

The publishing side (JovieInc/Jovie#28985) puts a `freshness` block in the
snapshot: `collectedAt`, `expiresAt`, `gapSeconds`, `missedCollections` and
`collection.status`. This module is the read side: it publishes the live age and
the contract's own verdict where consumers already read the block, and raises an
operator alert when the snapshot is past `expiresAt` or its collection was
partial. Visibility only — nothing gates on it.
"""
from __future__ import annotations

import json
import time
from datetime import datetime
from pathlib import Path

# The snapshot's own contract (scripts/lib/shipping-slo-freshness.mjs) says a
# reader calls it stale 30h after collection: one daily cadence plus slack for a
# slow run. Used only when the block does not carry its own numbers.
SLO_STALE_AFTER_S = 30 * 3600
SLO_FRESHNESS_ALERT = "slo-snapshot-stale"
# The fetch is cached for an hour so ticks stay cheap.
SLO_CACHE_S = 3600


def _read_json(path: Path, default):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return default


def _iso_epoch(value) -> float | None:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError):
        return None


def fetch_slo(host, lane) -> dict | None:
    """Latest committed shipping-SLO snapshot, cached for an hour so ticks stay
    cheap. Best-effort: a failed fetch keeps the last cached copy."""
    cache = host.state / "slo.json"
    record = _read_json(cache, {})
    fetched_at = _iso_epoch(record.get("fetchedAt"))
    if fetched_at is not None and time.time() - fetched_at < SLO_CACHE_S and record.get("snapshot"):
        return record["snapshot"]
    try:
        lane.load_github_env()
        from gh_budget import gh_call  # shared GitHub ledger, retry and quota deferral
        from atomic_state import atomic_write_text  # readers never see a half-written cache
        raw = gh_call(["api", "repos/JovieInc/Jovie/contents/docs/metrics/shipping-slo-latest.json",
                       "-H", "Accept: application/vnd.github.raw"], priority="poll")
        if raw.returncode == 0 and raw.stdout.strip():
            snapshot = json.loads(raw.stdout)
            atomic_write_text(cache, json.dumps({"fetchedAt": datetime.now().astimezone().isoformat(),
                                                 "snapshot": snapshot}))
            return snapshot
    except (OSError, ValueError, RuntimeError):
        pass
    return record.get("snapshot")


def slo_freshness(snapshot: dict | None, now: float) -> dict | None:
    """The snapshot's live age and the freshness contract's verdict.

    Reads the published `freshness` block when it exists. An older snapshot
    still states when it was generated, so the age falls back to that; with
    neither, the age is `None` and the state `unknown` — never a fabricated 0.
    """
    if snapshot is None:
        return None
    block = snapshot.get("freshness") or {}
    collected_at = block.get("collectedAt")
    source = "freshness"
    if not collected_at:
        collected_at = snapshot.get("collectedAt") or snapshot.get("generatedAt") or snapshot.get("at")
        source = "generatedAt" if collected_at else "none"
    collected_ts = _iso_epoch(collected_at)
    age = None if collected_ts is None else max(0, int(now - collected_ts))
    stale_after = block.get("staleAfterSeconds")
    stale_after = stale_after if isinstance(stale_after, int) and stale_after > 0 else SLO_STALE_AFTER_S
    expires_at = block.get("expiresAt")
    expires_ts = _iso_epoch(expires_at)
    if expires_ts is not None:
        stale = now > expires_ts
    elif age is not None:
        stale = age > stale_after
    else:
        stale = None
    collection = block.get("collection") or {}
    status = collection.get("status")
    unavailable = collection.get("unavailableSources") or []
    problems = []
    if not block:
        problems.append("freshness-block-missing")
        if source == "generatedAt":
            problems.append("age-from-snapshot-timestamp")
    if age is None:
        problems.append("age-unknown")
    elif stale:
        problems.append("snapshot-stale")
    if status not in (None, "collected"):
        problems.append(f"collection-{status}")
    return {"state": "unknown" if stale is None else ("stale" if stale else "current"),
            "source": source, "collectedAt": collected_at, "expiresAt": expires_at,
            "ageSeconds": age, "staleAfterSeconds": stale_after, "stale": stale,
            "gapSeconds": block.get("gapSeconds"), "missedCollections": block.get("missedCollections"),
            "collectionStatus": status, "unavailableSources": list(unavailable),
            "collectionId": collection.get("collectionId"), "problems": problems}


def freshness_alert(freshness: dict | None) -> str | None:
    """One operator line when the embedded SLO snapshot is not current, else None."""
    if not freshness or not freshness["problems"]:
        return None
    age = freshness["ageSeconds"]
    age_text = "age unknown" if age is None else f"{age // 3600}h old"
    missed = freshness["missedCollections"]
    detail = []
    if missed:
        detail.append(f"{missed} missed collection(s)")
    if freshness["gapSeconds"]:
        detail.append(f"{freshness['gapSeconds'] // 3600}h gap since the previous snapshot")
    if freshness["collectionStatus"] and freshness["collectionStatus"] != "collected":
        sources = ",".join(freshness["unavailableSources"]) or "unnamed"
        detail.append(f"collection {freshness['collectionStatus']} ({sources})")
    return (f"shipping SLO snapshot is {age_text} (stale after "
            f"{freshness['staleAfterSeconds'] // 3600}h, collected {freshness['collectedAt'] or 'unknown'}): "
            f"{', '.join(detail) or ', '.join(freshness['problems'])} — stage timings, queue wait and "
            "lead time are frozen, not current")
