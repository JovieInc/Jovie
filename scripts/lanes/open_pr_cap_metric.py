"""Open-PR cap metric and alert (JOV-17524, Tim 2026-12-18).

While JovieInc/Jovie has CAP or more open non-draft PRs, pr:open refuses new shipping PRs (exit 75)
and the Open PR Cap workflow returns over-cap PRs to draft (scripts/lib/open-pr-cap.mjs). This
module turns that into a live readout: the non-draft count, whether the cap binds and since when,
and cap blocks per day. Confirmed enforcement counts receipts only; current draft state is not proof
(an author can draft a flagged PR by hand), so label state is reported as current-state counts:

  redraftReceipts24h  backstop redraft receipts: a ConvertToDraftEvent by github-actions in the last 24 h
                      joined to the backstop's own success comment (CAP_MARKER + REDRAFT_TEXT, also by
                      github-actions) posted within RECEIPT_JOIN_S after it. github-actions is shared by
                      every workflow, so the event alone is not attributed. The backstop comments once
                      per PR, so a later second redraft has no receipt (undercounts, never overcounts).
  actionsConversions24h  GitHub Actions draft conversions on cap-labelled PRs in the last 24 h, any
                      workflow: unattributed, never counted as backstop enforcement
  prOpenBlocks24h     refused open-pr-cap rows in this host's pr-open.jsonl in the last 24 h (receipt)
  blocks24h           confirmed enforcement only: redraftReceipts24h + prOpenBlocks24h
  labelledDraftNow    current state: labelled PRs updated in 24 h that are drafts now (any actor)
  labelledReadyNow    current state: labelled open PRs updated in 24 h that are non-draft now
                      (flagged without enforcement, or re-readied)

shipping_scale_gate.py refreshes it with the gate (same GraphQL read, no new loop), publishes it in
the gate readout and autoscale's public status, and the throughput sentinel alerts through the
doctor's Tracker when the cap has bound for BINDING_ALERT_S or blocks pass BLOCKS_ALERT per day.

JOV-17672 replaced the flat count with per-lane admission (scripts/lib/lane-admission.mjs). The row
now carries the live per-lane readout (budget, open, queued, pass rate, repair backlog) from
`node scripts/lane-admission.mjs readout --json`, the flat cap binds only while that readout is
unreadable, and any cross-lane hold (a refusal decided by the flat fallback) alerts at once.
"""
from __future__ import annotations

import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

CAP = 20
LABEL = "open-pr-cap"
PUBLICATION_LOG = Path.home() / ".local/state/jovie-lanes/pr-open.jsonl"  # scripts/lib/pr-publication.mjs
DAY_S = 24 * 3600
BINDING_ALERT_S = 12 * 3600
BLOCKS_ALERT = 20
ACTIONS_LOGIN = "github-actions"  # GITHUB_TOKEN identity, shared by every workflow
CAP_MARKER = "<!-- jovie-open-pr-cap/v1 -->"  # scripts/lib/open-pr-cap.mjs
REDRAFT_TEXT = "Moved back to draft by "  # its success comments (lane or flat), never the fallback one
RECEIPT_JOIN_S = 300
REPO_ROOT = Path(__file__).resolve().parents[2]
LANE_READOUT_TIMEOUT_S = 90


def pr_open_blocks(now: float, path: Path = PUBLICATION_LOG, cross_lane_only: bool = False) -> int | None:
    """Refused open-pr-cap admissions pr:open recorded in the last 24 h; None when the log is unreadable.

    cross_lane_only counts only refusals the flat fallback decided (reason open-pr-cap): those held a
    PR for other lanes' open PRs. Lane-budget refusals hold a lane for its own PRs and never count.
    """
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
        if cross_lane_only and row.get("reason") != "open-pr-cap":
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

    def by_actions(rows, who: str) -> list:
        return [row for row in rows if isinstance(row, dict) and (row.get(who) or {}).get("login") == ACTIONS_LOGIN]

    def conversions(pr: dict) -> list[float]:
        stamps = [_epoch(e.get("createdAt")) for e in by_actions(((pr.get("timelineItems") or {}).get("nodes")) or [], "actor")]
        return [at for at in stamps if at is not None and 0 <= now - at <= DAY_S]

    def receipt(pr: dict) -> bool:
        notes = [_epoch(c.get("createdAt")) for c in by_actions(((pr.get("comments") or {}).get("nodes")) or [], "author")
                 if str(c.get("body") or "").startswith(CAP_MARKER) and REDRAFT_TEXT in str(c.get("body") or "")]
        return any(note is not None and 0 <= note - at <= RECEIPT_JOIN_S for at in conversions(pr) for note in notes)

    return {"receipts": sum(receipt(pr) for pr in prs),
            "actionsConversions": sum(bool(conversions(pr)) for pr in prs),
            "draftNow": sum(pr.get("isDraft") is True for pr in prs),
            "readyNow": sum(pr.get("isDraft") is False and pr.get("state") == "OPEN" for pr in prs),
            "complete": search.get("issueCount") == len(prs)}


def cross_lane_holds(now: float, path: Path = PUBLICATION_LOG) -> int | None:
    return pr_open_blocks(now, path, cross_lane_only=True)


def lane_rows(run=subprocess.run) -> list | None:
    """Live per-lane readout rows, or None when GitHub or node cannot say."""
    try:
        out = run(["node", str(REPO_ROOT / "scripts/lane-admission.mjs"), "readout", "--json"], capture_output=True,
                  text=True, timeout=LANE_READOUT_TIMEOUT_S, check=False)
        rows = json.loads(out.stdout).get("rows") if out.returncode == 0 else None
    except (OSError, ValueError, subprocess.SubprocessError, AttributeError):
        return None
    return rows if isinstance(rows, list) else None


def metric(previous: dict | None, non_draft, labelled: dict | None, pr_open, now: float, lanes=None, cross_lane=None) -> dict:
    """Pure: the readout row, carrying bindingSince across refreshes. The flat cap binds only without lane rows."""
    previous = previous if isinstance(previous, dict) else {}
    labelled = labelled if isinstance(labelled, dict) else {}
    known = isinstance(non_draft, int)
    lanes = lanes if isinstance(lanes, list) else None
    binding = known and non_draft >= CAP and lanes is None
    since = previous.get("bindingSince") if previous.get("binding") is True else None
    receipts = _count(labelled.get("receipts"))
    confirmed = [n for n in (receipts, pr_open) if isinstance(n, int)]
    return {"nonDraft": non_draft if known else None, "cap": CAP, "binding": binding,
            "bindingSince": (since if isinstance(since, (int, float)) else now) if binding else None,
            "redraftReceipts24h": receipts, "actionsConversions24h": _count(labelled.get("actionsConversions")),
            "prOpenBlocks24h": _count(pr_open),
            "blocks24h": sum(confirmed) if confirmed else None,
            "labelledDraftNow": _count(labelled.get("draftNow")), "labelledReadyNow": _count(labelled.get("readyNow")),
            "labelledComplete": labelled.get("complete"), "observedAt": now, "lanes": lanes,
            "crossLaneHolds24h": cross_lane if isinstance(cross_lane, int) else None}


def readout_line(row: dict | None) -> str:
    if not isinstance(row, dict) or row.get("nonDraft") is None:
        return "Open-PR cap: non-draft count unreadable."
    state = "BINDING" if row.get("binding") else "open"
    partial = "" if row.get("labelledComplete") is not False else " (first 50 labelled PRs only)"
    line = (f"Open-PR cap: {state}, {row['nonDraft']} non-draft open PRs (cap {row['cap']}); confirmed enforcement "
            f"24 h (receipts): {row.get('blocks24h')} (backstop redraft receipts {row.get('redraftReceipts24h')}, "
            f"pr:open refusals {row.get('prOpenBlocks24h')}); GitHub Actions draft conversions on cap-labelled PRs "
            f"(any workflow, unattributed): {row.get('actionsConversions24h')}; current state of labelled PRs{partial}: "
            f"{row.get('labelledDraftNow')} draft now, {row.get('labelledReadyNow')} still non-draft "
            "(current-state counts, not enforcement).")
    lanes = row.get("lanes")
    if not isinstance(lanes, list):
        return line + " Lane readout unreadable; the flat cap is the fallback."
    parts = []
    for lane in lanes:
        if not isinstance(lane, dict):
            continue
        rate = lane.get("passRate")
        parts.append(f"{lane.get('lane')} {lane.get('open')}/{lane.get('budget')}"
                     f" pass {'-' if rate is None else f'{round(rate * 100)}%'}"
                     f" repair {lane.get('repairBacklog')}{' CHURNING' if lane.get('churning') else ''}")
    return (line + f" Lanes (open/budget): {'; '.join(parts)}. Cross-lane holds 24 h: "
            f"{row.get('crossLaneHolds24h')}.")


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
    if isinstance(row.get("crossLaneHolds24h"), int) and row["crossLaneHolds24h"] > 0:
        out["lane-cross-lane-hold"] = (
            f"stage open: {row['crossLaneHolds24h']} cross-lane holds in 24 h: the flat open-PR cap decided "
            f"because lane data was unreadable, so a PR waited on other lanes' open PRs (JOV-17672)")
    if isinstance(row.get("blocks24h"), int) and row["blocks24h"] >= BLOCKS_ALERT:
        out["open-pr-cap-blocks"] = (
            f"stage open: {row['blocks24h']} confirmed open-PR cap blocks in 24 h (backstop redraft receipts "
            f"{row.get('redraftReceipts24h')}, pr:open {row.get('prOpenBlocks24h')}); agents keep opening into a full backlog")
    waiting, parked = row.get("greenDraftsWaiting") or [], row.get("greenDraftsParked") or []
    if waiting:
        out["green-draft-waiting"] = (
            f"stage green->ready: {len(waiting)} green draft(s) not released for over 12 h: "
            f"{', '.join(f'#{n}' for n in waiting[:10])}; land PRs in the full lane or read the skip reason in Auto-Ready Agent Drafts")
    if parked:
        out["green-draft-parked"] = (
            f"stage green->ready: {len(parked)} green draft(s) held only by a park marker for over 12 h: "
            f"{', '.join(f'#{n}' for n in parked[:10])}; if the PR limit was the only reason, its owner runs "
            "`pnpm pr:open update N --on-green`, otherwise the park stands")
    if isinstance(row.get("labelledReadyNow"), int) and row["labelledReadyNow"] > 0:
        out["open-pr-cap-not-enforced"] = (
            f"stage open: {row['labelledReadyNow']} open-pr-cap-labelled PR(s) updated in 24 h are non-draft now; the "
            "backstop flags over-cap PRs but cannot redraft them (convertPullRequestToDraft not accessible to its token)")
    return out
