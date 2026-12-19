"""Open-PR cap metric and alert (JOV-17524, Tim 2026-12-18).

While JovieInc/Jovie has CAP or more open non-draft PRs, pr:open refuses new shipping PRs (exit 75)
and the Open PR Cap workflow returns over-cap PRs to draft (scripts/lib/open-pr-cap.mjs). This
module turns that into a live readout: the non-draft count, whether the cap binds and since when,
and cap blocks per day. Confirmed enforcement counts receipts only; current draft state is not proof
(an author can draft a flagged PR by hand), so label state is reported as current-state counts:

  redraftReceipts24h  labelled PRs with a ConvertToDraftEvent by the backstop's workflow identity
                      (REDRAFT_ACTORS) created in the last 24 h: the exact conversion, timed (receipt)
  prOpenBlocks24h     refused open-pr-cap rows in this host's pr-open.jsonl in the last 24 h (receipt)
  blocks24h           confirmed enforcement only: redraftReceipts24h + prOpenBlocks24h
  labelledDraftNow    current state: labelled PRs updated in 24 h that are drafts now (any actor)
  labelledReadyNow    current state: labelled open PRs updated in 24 h that are non-draft now
                      (flagged without enforcement, or re-readied)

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
REDRAFT_ACTORS = frozenset({"github-actions"})  # GITHUB_TOKEN in .github/workflows/open-pr-cap.yml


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


def _epoch(value) -> float | None:
    try:
        return datetime.strptime(str(value)[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc).timestamp()
    except ValueError:
        return None


def labelled_counts(search, now: float) -> dict:
    """Receipts and current-state counts from the labelled-PR search (issueCount + nodes with timelines)."""
    if not isinstance(search, dict) or not isinstance(search.get("nodes"), list):
        return {}
    prs = [node for node in search["nodes"] if isinstance(node, dict) and node.get("number")]

    def receipt(pr: dict) -> bool:
        events = ((pr.get("timelineItems") or {}).get("nodes")) or []
        return any(isinstance(e, dict) and ((e.get("actor") or {}).get("login") in REDRAFT_ACTORS)
                   and (at := _epoch(e.get("createdAt"))) is not None and 0 <= now - at <= DAY_S for e in events)

    return {"receipts": sum(receipt(pr) for pr in prs),
            "draftNow": sum(pr.get("isDraft") is True for pr in prs),
            "readyNow": sum(pr.get("isDraft") is False and pr.get("state") == "OPEN" for pr in prs),
            "complete": search.get("issueCount") == len(prs)}


def metric(previous: dict | None, non_draft, labelled: dict | None, pr_open, now: float) -> dict:
    """Pure: the readout row, carrying bindingSince across refreshes."""
    previous = previous if isinstance(previous, dict) else {}
    labelled = labelled if isinstance(labelled, dict) else {}
    known = isinstance(non_draft, int)
    binding = known and non_draft >= CAP
    since = previous.get("bindingSince") if previous.get("binding") is True else None
    receipts = _count(labelled.get("receipts"))
    confirmed = [n for n in (receipts, pr_open) if isinstance(n, int)]
    return {"nonDraft": non_draft if known else None, "cap": CAP, "binding": binding,
            "bindingSince": (since if isinstance(since, (int, float)) else now) if binding else None,
            "redraftReceipts24h": receipts, "prOpenBlocks24h": _count(pr_open),
            "blocks24h": sum(confirmed) if confirmed else None,
            "labelledDraftNow": _count(labelled.get("draftNow")), "labelledReadyNow": _count(labelled.get("readyNow")),
            "labelledComplete": labelled.get("complete"), "observedAt": now}


def readout_line(row: dict | None) -> str:
    if not isinstance(row, dict) or row.get("nonDraft") is None:
        return "Open-PR cap: non-draft count unreadable."
    state = "BINDING" if row.get("binding") else "open"
    partial = "" if row.get("labelledComplete") is not False else " (first 50 labelled PRs only)"
    return (f"Open-PR cap: {state}, {row['nonDraft']} non-draft open PRs (cap {row['cap']}); confirmed enforcement "
            f"24 h (receipts): {row.get('blocks24h')} (backstop redraft receipts {row.get('redraftReceipts24h')}, "
            f"pr:open refusals {row.get('prOpenBlocks24h')}); current state of labelled PRs{partial}: "
            f"{row.get('labelledDraftNow')} draft now, {row.get('labelledReadyNow')} still non-draft "
            "(current-state counts, not enforcement).")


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
            f"stage open: {row['blocks24h']} confirmed open-PR cap blocks in 24 h (backstop redraft receipts "
            f"{row.get('redraftReceipts24h')}, pr:open {row.get('prOpenBlocks24h')}); agents keep opening into a full backlog")
    if isinstance(row.get("labelledReadyNow"), int) and row["labelledReadyNow"] > 0:
        out["open-pr-cap-not-enforced"] = (
            f"stage open: {row['labelledReadyNow']} open-pr-cap-labelled PR(s) updated in 24 h are non-draft now; the "
            "backstop flags over-cap PRs but cannot redraft them (convertPullRequestToDraft not accessible to its token)")
    return out
