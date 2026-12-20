"""Open-PR cap metric and alert (JOV-17524, Tim 2026-12-18).

While JovieInc/Jovie has CAP or more open non-draft PRs, pr:open refuses new shipping PRs (exit 75)
and the Open PR Cap workflow returns over-cap PRs to draft (scripts/lib/open-pr-cap.mjs). This
module turns that into a live readout: the non-draft count, whether the cap binds and since when,
and cap blocks per day, counted from both sides:

  backstopBlocks24h  PRs carrying the open-pr-cap label updated in the last 24 h (one GraphQL count)
  prOpenBlocks24h    refused open-pr-cap rows in this host's pr-open.jsonl in the last 24 h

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


def metric(previous: dict | None, non_draft, backstop_blocks, pr_open, now: float, lanes=None, cross_lane=None) -> dict:
    """Pure: the readout row, carrying bindingSince across refreshes. The flat cap binds only without lane rows."""
    previous = previous if isinstance(previous, dict) else {}
    known = isinstance(non_draft, int)
    lanes = lanes if isinstance(lanes, list) else None
    binding = known and non_draft >= CAP and lanes is None
    since = previous.get("bindingSince") if previous.get("binding") is True else None
    blocks = [n for n in (backstop_blocks, pr_open) if isinstance(n, int)]
    return {"nonDraft": non_draft if known else None, "cap": CAP, "binding": binding,
            "bindingSince": (since if isinstance(since, (int, float)) else now) if binding else None,
            "backstopBlocks24h": backstop_blocks if isinstance(backstop_blocks, int) else None,
            "prOpenBlocks24h": pr_open if isinstance(pr_open, int) else None,
            "blocks24h": sum(blocks) if blocks else None, "observedAt": now, "lanes": lanes,
            "crossLaneHolds24h": cross_lane if isinstance(cross_lane, int) else None}


def readout_line(row: dict | None) -> str:
    if not isinstance(row, dict) or row.get("nonDraft") is None:
        return "Open-PR cap: non-draft count unreadable."
    state = "BINDING" if row.get("binding") else "open"
    line = (f"Open-PR cap: {state}, {row['nonDraft']} non-draft open PRs (cap {row['cap']}); cap blocks 24 h: "
            f"{row.get('blocks24h')} (backstop {row.get('backstopBlocks24h')}, pr:open {row.get('prOpenBlocks24h')}).")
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
            f"stage open: {row['blocks24h']} open-PR cap blocks in 24 h (backstop {row.get('backstopBlocks24h')}, "
            f"pr:open {row.get('prOpenBlocks24h')}); agents keep opening into a full backlog")
    return out
