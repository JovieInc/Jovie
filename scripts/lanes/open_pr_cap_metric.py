"""Open-PR cap metric and alert (JOV-17524, Tim 2026-12-18).

While JovieInc/Jovie has CAP or more open non-draft PRs, pr:open refuses new shipping PRs (exit 75)
and the Open PR Cap workflow returns over-cap PRs to draft (scripts/lib/open-pr-cap.mjs). This
module turns that into a live readout: the non-draft count, whether the cap binds and since when,
and cap blocks per day. Only enforced blocks count as blocks; a PR the backstop could not return to
draft is detection only and is reported apart, so a green fallback run never reads as enforcement:

  backstopRedrafted24h  open-pr-cap-labelled PRs updated in 24 h that are drafts now (enforced)
  backstopFlagged24h    open-pr-cap-labelled PRs updated in 24 h that are still non-draft: flagged, not
                        redrafted (detection only; also a redrafted PR its author re-readied)
  prOpenBlocks24h       refused open-pr-cap rows in this host's pr-open.jsonl in the last 24 h (enforced)
  blocks24h             enforced blocks only: backstopRedrafted24h + prOpenBlocks24h

shipping_scale_gate.py refreshes it with the gate (same GraphQL read, no new loop), publishes it in
the gate readout and autoscale's public status, and the throughput sentinel alerts through the
doctor's Tracker when the cap has bound for BINDING_ALERT_S or blocks pass BLOCKS_ALERT per day.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

CAP = 20
LABEL = "open-pr-cap"
PUBLICATION_LOG = Path.home() / ".local/state/jovie-lanes/pr-open.jsonl"  # scripts/lib/pr-publication.mjs
DAY_S = 24 * 3600
BINDING_ALERT_S = 12 * 3600
BLOCKS_ALERT = 20


def pr_open_blocks(now: float, path: Path = PUBLICATION_LOG) -> int | None:
    """Refused open-pr-cap admissions pr:open recorded in the last 24 h; None when the log is unreadable."""
    if not path.exists():
        return 0
    count = 0
    try:
        lines = path.read_text(errors="replace").splitlines()
    except OSError:
        return None
    for line in lines[-20000:]:
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if not isinstance(row, dict) or row.get("cmd") != "open-pr-cap" or row.get("allowed") is not False:
            continue
        try:
            at = datetime.strptime(str(row.get("at"))[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc).timestamp()
        except ValueError:
            continue
        if 0 <= now - at <= DAY_S:
            count += 1
    return count


def _count(value) -> int | None:
    return value if isinstance(value, int) else None


def metric(previous: dict | None, non_draft, redrafted, flagged, pr_open, now: float) -> dict:
    """Pure: the readout row, carrying bindingSince across refreshes."""
    previous = previous if isinstance(previous, dict) else {}
    known = isinstance(non_draft, int)
    binding = known and non_draft >= CAP
    since = previous.get("bindingSince") if previous.get("binding") is True else None
    enforced = [n for n in (redrafted, pr_open) if isinstance(n, int)]
    return {"nonDraft": non_draft if known else None, "cap": CAP, "binding": binding,
            "bindingSince": (since if isinstance(since, (int, float)) else now) if binding else None,
            "backstopRedrafted24h": _count(redrafted), "backstopFlagged24h": _count(flagged),
            "prOpenBlocks24h": _count(pr_open), "blocks24h": sum(enforced) if enforced else None, "observedAt": now}


def readout_line(row: dict | None) -> str:
    if not isinstance(row, dict) or row.get("nonDraft") is None:
        return "Open-PR cap: non-draft count unreadable."
    state = "BINDING" if row.get("binding") else "open"
    return (f"Open-PR cap: {state}, {row['nonDraft']} non-draft open PRs (cap {row['cap']}); enforced blocks 24 h: "
            f"{row.get('blocks24h')} (backstop redrafted {row.get('backstopRedrafted24h')}, pr:open "
            f"{row.get('prOpenBlocks24h')}); flagged but NOT redrafted 24 h: {row.get('backstopFlagged24h')} "
            "(detection only, not enforcement).")


def read_row(state_dir) -> dict | None:
    """The row shipping_scale_gate.py last wrote into its state file (shipping-scale-gate.json)."""
    try:
        row = json.loads((Path(state_dir) / "shipping-scale-gate.json").read_text()).get("openPrCap")
    except (OSError, ValueError, AttributeError):
        return None
    return row if isinstance(row, dict) else None


def alerts(row: dict | None, now: float, stale_s: float = 3600) -> dict[str, str]:
    """Sentinel alerts: stable key -> one-line cause with its evidence."""
    if not isinstance(row, dict) or not isinstance(row.get("observedAt"), (int, float)) or now - row["observedAt"] > stale_s:
        return {}
    out: dict[str, str] = {}
    since = row.get("bindingSince")
    if row.get("binding") and isinstance(since, (int, float)) and now - since >= BINDING_ALERT_S:
        out["open-pr-cap-binding"] = (
            f"stage open->landed: the open-PR cap has held new shipping PRs for {round((now - since) / 3600)} h "
            f"({row.get('nonDraft')} non-draft open PRs, cap {row.get('cap')}); land or close existing PRs")
    if isinstance(row.get("blocks24h"), int) and row["blocks24h"] >= BLOCKS_ALERT:
        out["open-pr-cap-blocks"] = (
            f"stage open: {row['blocks24h']} enforced open-PR cap blocks in 24 h (backstop redrafted "
            f"{row.get('backstopRedrafted24h')}, pr:open {row.get('prOpenBlocks24h')}); agents keep opening into a full backlog")
    if isinstance(row.get("backstopFlagged24h"), int) and row["backstopFlagged24h"] > 0:
        out["open-pr-cap-not-enforced"] = (
            f"stage open: {row['backstopFlagged24h']} PR(s) over the open-PR cap in 24 h stayed non-draft; the backstop "
            "flagged them (label + comment) but could not redraft (convertPullRequestToDraft not accessible to its token)")
    return out
