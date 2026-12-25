#!/usr/bin/env python3
"""The gate for scaling shipping back up, and its live readout (JOV-17524).

Remediation and verification run wide and independently of shipping: repair seats, the hosted
PR Remediation Swarm and the verifier (remediation_verify.py) are never capped here. Shipping,
the seats that claim new issues, stays at SHIPPING_INTAKE_CAP fleet-wide until all three hold:

  1. backlog: open non-draft PRs <= OPEN_NON_DRAFT_MAX;
  2. queue: >= MERGE_GROUP_SUCCESS_MIN of the last MERGE_GROUP_WINDOW completed CI merge_group
     runs passed (cancelled excluded, canon/MERGE_QUEUE_STEWARD.md), and the queue head has not
     sat more than HEAD_STUCK_MAX_S;
  3. remediation: >= VERIFIED_REPAIRS_MIN distinct PRs confirmed landed or repaired by the
     independent verifier in the last 24 h, and zero silent skips (a stuck PR nobody holds).

The gate opens on the first refresh where all three hold and closes once any one has failed
continuously for CLOSE_AFTER_S. An unreadable signal is a failing signal, and a missing or stale
gate file reads as closed, so the cap fails safe. The Gem lanes tick (the one scheduler,
JOV-INV-042) refreshes the file on the owner host (CREDENTIALS_SPEND_OWNER) at most every REFRESH_S in a detached child; autoscale reads it.

api-budget: github-app-graphql 400/hr - one refresh per REFRESH_S: backlog count, queue head, up to 6 PR pages (~60 points)
api-budget: github-app-core 4/hr - one merge_group CI runs page per refresh
"""
from __future__ import annotations

import json
import os
import re
import socket
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import open_pr_cap_metric as cap  # noqa: E402  (JOV-17524 open-PR cap readout)
import remediation_verify as rv  # noqa: E402  (verdict identity, claim and check parsing)
from atomic_state import atomic_write_text  # noqa: E402

SCHEMA = "jovie-shipping-scale-gate/v1"
STATE_FILE = "shipping-scale-gate.json"
SHIPPING_INTAKE_CAP = 8
OPEN_NON_DRAFT_MAX = 40
MERGE_GROUP_WINDOW, MERGE_GROUP_SUCCESS_MIN = 16, 0.80
HEAD_STUCK_MAX_S = 45 * 60
VERIFIED_REPAIRS_MIN, PROOF_WINDOW_S = 10, 24 * 3600
SILENT_AFTER_S = 2 * 3600
CLOSE_AFTER_S = 2 * 3600
REFRESH_S = 15 * 60
STALE_S = 3600
PR_PAGES = 6
CONDITIONS = ("backlog", "queue", "remediation")
# A PR carrying one of these is handed off (held, exhausted, escalated, on its last try): not silent.
HANDOFF_LABELS = frozenset({"hold", "do-not-merge", "lane-fix-exhausted", "repair-budget-spent", "queue-poison",
                            "swarm-gave-up", "last-repair-try", "hold:dependency", "needs-human"})
GREEN_DRAFT_WAIT_S = 12 * 3600
DRAFT_HOLD_LABELS = HANDOFF_LABELS | {"gated", "incident", "needs-outside-review", "do-not-ready", "queue-deferred", "security"}
PARK_RE = re.compile(r"<!--\s*jovie-auto-ready:\s*park\s*-->", re.I)  # scripts/lib/auto-ready-provenance.mjs
STUCK_LABELS = frozenset({"lane-fix-red", "lane-fix-conflict", "lane-fix-dequeued", "lane-fix-stale"})
ACTION_PREFIXES = ("🤖 lane claim ", "🤖 lane released ", "🤖 swarm receipt ", rv.VERDICT_PREFIX)
CONTEXTS = rv.CONTEXTS
BACKLOG_QUERY = """query($owner:String!,$name:String!,$open:String!,$capped:String!){
open:search(query:$open,type:ISSUE,first:1){issueCount}
capped:search(query:$capped,type:ISSUE,first:50){issueCount nodes{... on PullRequest{number state isDraft
timelineItems(itemTypes:[CONVERT_TO_DRAFT_EVENT],last:5){nodes{... on ConvertToDraftEvent{createdAt actor{login}}}}
comments(last:20){nodes{author{login} body createdAt}}}}}
repository(owner:$owner,name:$name){mergeQueue(branch:"main"){entries(first:1){totalCount nodes{enqueuedAt pullRequest{number}}}}
pullRequests(baseRefName:"main",states:MERGED,first:5,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{mergedAt}}}}"""
PRS_QUERY = """query($q:String!,$after:String){search(query:$q,type:ISSUE,first:40,after:$after){
pageInfo{hasNextPage endCursor} nodes{... on PullRequest{number body state isDraft merged isInMergeQueue mergeable
isCrossRepository headRefOid labels(first:30){nodes{name}} comments(last:30){nodes{author{login} body createdAt}}
commits(last:1){nodes{commit{oid committedDate %s}}}}}}}""" % CONTEXTS


def _obj(value) -> dict:
    return value if isinstance(value, dict) else {}


def condition(ok: bool | None, value, target, detail: str) -> dict:
    return {"ok": ok is True, "known": ok is not None, "value": value, "target": target, "detail": detail}


def backlog(obs: dict) -> dict:
    count = obs.get("openNonDraft")
    known = isinstance(count, int)
    return condition(count <= OPEN_NON_DRAFT_MAX if known else None, count, f"<= {OPEN_NON_DRAFT_MAX}",
                     f"{count} open non-draft PRs to main" if known else "open PR count unreadable")


def queue(obs: dict, now: float) -> dict:
    runs = obs.get("mergeGroupRuns")
    head = obs.get("queueHead")
    if not isinstance(runs, list) or not isinstance(head, dict):
        return condition(None, None, f">= {MERGE_GROUP_SUCCESS_MIN:.0%} of {MERGE_GROUP_WINDOW}; head <= 45 min",
                         "merge-group runs or queue head unreadable")
    window = [run for run in runs if run.get("conclusion") not in ("cancelled", "skipped", None)][:MERGE_GROUP_WINDOW]
    rate = sum(run.get("conclusion") == "success" for run in window) / len(window) if window else None
    since = max([stamp for stamp in (rv.epoch(head.get("enqueuedAt")), rv.epoch(head.get("lastMergeAt"))) if stamp] or [now])
    age = 0 if not head.get("number") else max(0, now - since)
    ok = len(window) >= MERGE_GROUP_WINDOW and rate is not None and rate >= MERGE_GROUP_SUCCESS_MIN and age <= HEAD_STUCK_MAX_S
    detail = (f"{sum(r.get('conclusion') == 'success' for r in window)}/{len(window)} merge groups green; "
              f"head #{head.get('number') or '-'} at position 1 for {int(age // 60)} min")
    return condition(ok, {"successRate": None if rate is None else round(rate, 3), "groups": len(window),
                          "headPr": head.get("number"), "headMinutes": int(age // 60)},
                     f">= {MERGE_GROUP_SUCCESS_MIN:.0%} of {MERGE_GROUP_WINDOW}; head <= {HEAD_STUCK_MAX_S // 60} min", detail)


def labels(pr: dict) -> set[str]:
    return {str(node.get("name") or "").lower() for node in _obj(pr.get("labels")).get("nodes") or []}


def head_commit(pr: dict) -> dict:
    return _obj(((_obj(pr.get("commits")).get("nodes") or [{}])[0] or {}).get("commit"))


def comments(pr: dict) -> list[dict]:
    return [row for row in _obj(pr.get("comments")).get("nodes") or [] if isinstance(row, dict)]


def stuck(pr: dict) -> bool:
    if pr.get("state") != "OPEN" or pr.get("isCrossRepository") or pr.get("isInMergeQueue"):
        return False
    return (str(pr.get("mergeable") or "").upper() == "CONFLICTING" or bool(labels(pr) & STUCK_LABELS)
            or bool(rv.red(rv.latest_checks(rv.contexts(head_commit(pr))))))


def green_drafts(prs, now: float) -> dict:
    """Green, conflict-free, unheld drafts past GREEN_DRAFT_WAIT_S, split by whether a park marker holds them (JOV-17728)."""
    if not isinstance(prs, list):
        return {"greenDraftsWaiting": None, "greenDraftsParked": None}
    rows: dict[bool, list[int]] = {True: [], False: []}
    for pr in prs:
        if (pr.get("state") != "OPEN" or pr.get("isDraft") is not True or pr.get("isCrossRepository")
                or str(pr.get("mergeable") or "").upper() == "CONFLICTING" or labels(pr) & DRAFT_HOLD_LABELS):
            continue
        checks = rv.latest_checks(rv.contexts(head_commit(pr)))
        ready_at = rv.epoch(_obj(checks.get("PR Ready")).get("at"))
        if ready_at is None or any(row["state"] not in rv.GREEN for row in checks.values()) or now - ready_at < GREEN_DRAFT_WAIT_S:
            continue
        rows[bool(PARK_RE.search(str(pr.get("body") or "")))].append(pr["number"])
    return {"greenDraftsWaiting": sorted(rows[False]), "greenDraftsParked": sorted(rows[True])}


def silent(pr: dict, now: float) -> bool:
    """Stuck for SILENT_AFTER_S on this head with no handoff label and no repair action on it."""
    if not stuck(pr) or labels(pr) & HANDOFF_LABELS:
        return False
    committed = rv.epoch(head_commit(pr).get("committedDate"))
    if committed is None or now - committed < SILENT_AFTER_S:
        return False
    head = pr.get("headRefOid") or ""
    for row in comments(pr):
        body = str(row.get("body") or "")
        if not body.startswith(ACTION_PREFIXES):
            continue
        at = rv.epoch(row.get("createdAt"))
        if f"sha={head}" in body or f"to={head}" in body or (at is not None and now - at < SILENT_AFTER_S):
            return False
    return True


def remediation(obs: dict, now: float) -> dict:
    prs = obs.get("prs")
    if not isinstance(prs, list):
        return condition(None, None, f">= {VERIFIED_REPAIRS_MIN} verified in 24 h; 0 silent", "PR inventory unreadable")
    verified: dict[int, str] = {}
    for pr in prs:
        for row in rv.verdicts(comments(pr)):
            at = rv.epoch(row.get("createdAt"))
            if row.get("verdict") == "pass" and row.get("fixer") != rv.VERIFIER_HOST and at is not None \
                    and 0 <= now - at <= PROOF_WINDOW_S:
                verified[pr["number"]] = "landed" if pr.get("merged") else row.get("outcome") or "repaired"
    skipped = sorted(pr["number"] for pr in prs if silent(pr, now))
    ok = len(verified) >= VERIFIED_REPAIRS_MIN and not skipped
    outcomes = {kind: sum(value == kind for value in verified.values()) for kind in ("landed", "repaired")}
    return condition(ok, {"verified": len(verified), **outcomes, "verifiedPrs": sorted(verified),
                          "silentSkips": len(skipped), "silentPrs": skipped[:30]},
                     f">= {VERIFIED_REPAIRS_MIN} verified in 24 h; 0 silent",
                     f"{len(verified)} PRs verified landed/repaired in 24 h; {len(skipped)} silent skips")


def evaluate(obs: dict, now: float) -> dict:
    return {"backlog": backlog(obs), "queue": queue(obs, now), "remediation": remediation(obs, now)}


def advance(previous: dict | None, conditions: dict, now: float) -> dict:
    """Hysteresis. Pure: opens when every condition holds, closes after one fails CLOSE_AFTER_S."""
    previous = _obj(previous)
    since = _obj(previous.get("failingSince"))
    failing = {name: (since.get(name) if isinstance(since.get(name), (int, float)) else now)
               for name in CONDITIONS if not conditions[name]["ok"]}
    was_open = previous.get("open") is True
    if not failing:
        is_open, reason = True, "all-conditions-hold"
    elif was_open and all(now - at < CLOSE_AFTER_S for at in failing.values()):
        is_open, reason = True, "failing-within-grace:" + ",".join(sorted(failing))
    else:
        is_open, reason = False, ("closed-after-2h:" if was_open else "waiting:") + ",".join(sorted(failing))
    changed = is_open != was_open
    return {"schema": SCHEMA, "observedAt": now, "open": is_open, "reason": reason,
            "shippingIntakeCap": None if is_open else SHIPPING_INTAKE_CAP,
            "changedAt": now if changed else previous.get("changedAt"), "failingSince": failing,
            "conditions": conditions}


def read_state(state_dir) -> dict:
    try:
        return _obj(json.loads((Path(state_dir) / STATE_FILE).read_text()))
    except (OSError, ValueError):
        return {}


def intake_cap(state_dir, now: float | None = None) -> int | None:
    """Fleet-wide shipping intake seats: None (no gate cap) only on a fresh open gate."""
    now = time.time() if now is None else now
    state = read_state(state_dir)
    observed = state.get("observedAt")
    fresh = state.get("schema") == SCHEMA and isinstance(observed, (int, float)) and 0 <= now - observed <= STALE_S
    return None if fresh and state.get("open") is True else SHIPPING_INTAKE_CAP


def cap_intake(rows: dict, cap: int | None) -> dict:
    """Trim per-lane intakeEffective so the fleet total stays within cap. Repair seats
    (effective) are untouched: remediation never waits on the shipping gate. Pure."""
    if cap is None:
        return rows
    left = cap
    for name in sorted(rows, key=lambda key: (-(rows[key].get("intakeEffective") or 0), key)):
        row = rows[name]
        want = row.get("intakeEffective") or 0
        grant = min(want, left)
        if grant < want:
            row["intakeEffective"] = grant
            row["intakeBlockers"] = list(dict.fromkeys([*(row.get("intakeBlockers") or []), "shipping-scale-gate"]))
        left -= grant
    return rows


def readout(state: dict) -> str:
    lines = [f"## Shipping scale gate: {'OPEN' if state.get('open') else 'CLOSED'}", "",
             f"Shipping intake cap: {state.get('shippingIntakeCap') or 'none (gate open)'}. "
             "Remediation and verification are never capped by this gate.", "",
             "| Condition | Holds | Value | Target |", "|---|---|---|---|"]
    for name in CONDITIONS:
        row = _obj(_obj(state.get("conditions")).get(name))
        mark = "yes" if row.get("ok") else ("unknown" if not row.get("known") else "no")
        lines.append(f"| {name} | {mark} | {row.get('detail', '')} | {row.get('target', '')} |")
    lines += ["", f"Reason: {state.get('reason')}", "", cap.readout_line(state.get("openPrCap"))]
    return "\n".join(lines) + "\n"


def _gh(args: list[str]):
    return rv.gh(args)


def collect(now: float, read=rv.graphql, rest=_gh, lane_rows=cap.lane_rows) -> dict:
    owner, name = rv.REPO.split("/", 1)
    obs: dict = {}
    since = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now - PROOF_WINDOW_S))
    data = read(BACKLOG_QUERY, open=f"repo:{rv.REPO} is:pr is:open draft:false base:main",
                capped=f"repo:{rv.REPO} is:pr label:{cap.LABEL} updated:>={since}")
    if data:
        obs["openNonDraft"] = _obj(data.get("open")).get("issueCount")
        obs["capLabelled"] = cap.labelled_counts(data.get("capped"), now)
        repo = _obj(data.get("repository"))
        entries = _obj(_obj(repo.get("mergeQueue")).get("entries"))
        first = ((entries.get("nodes") or [{}])[0] or {})
        merges = [row.get("mergedAt") for row in _obj(repo.get("pullRequests")).get("nodes") or [] if row.get("mergedAt")]
        obs["queueHead"] = {"number": _obj(first.get("pullRequest")).get("number"), "enqueuedAt": first.get("enqueuedAt"),
                            "lastMergeAt": max(merges) if merges else None}
    runs = rest(["api", f"repos/{rv.REPO}/actions/workflows/ci.yml/runs?event=merge_group&status=completed&per_page=40"])
    try:
        obs["mergeGroupRuns"] = json.loads(runs.stdout)["workflow_runs"] if runs.returncode == 0 else None
    except (ValueError, KeyError, TypeError):
        obs["mergeGroupRuns"] = None
    prs: list | None = []
    for query in (f"repo:{rv.REPO} is:pr is:open base:main", f"repo:{rv.REPO} is:pr is:closed base:main closed:>={since}"):
        after = None
        for _page in range(PR_PAGES // 2):
            page = read(PRS_QUERY, q=query, **({"after": after} if after else {}))
            search = _obj(_obj(page).get("search"))
            if not page or "nodes" not in search:
                prs = None
                break
            prs.extend(node for node in search["nodes"] if isinstance(node, dict) and node.get("number"))
            info = _obj(search.get("pageInfo"))
            if not info.get("hasNextPage"):
                break
            after = info.get("endCursor")
        if prs is None:
            break
    obs["prs"] = prs
    obs["laneRows"] = lane_rows()  # JOV-17672 per-lane readout
    return obs


def refresh(state_dir, now: float | None = None, observe=collect, pr_open_blocks=cap.pr_open_blocks,
            cross_lane_holds=cap.cross_lane_holds) -> dict:
    now = time.time() if now is None else now
    obs, previous = observe(now), read_state(state_dir)
    state = advance(previous, evaluate(obs, now), now)
    state["openPrCap"] = cap.metric(previous.get("openPrCap"), obs.get("openNonDraft"), obs.get("capLabelled"),
                                    pr_open_blocks(now), now, obs.get("laneRows"), cross_lane_holds(now))
    state["openPrCap"].update(green_drafts(obs.get("prs"), now))
    atomic_write_text(Path(state_dir) / STATE_FILE, json.dumps(state, sort_keys=True))
    return state


def public_block(state_dir, now: float | None = None) -> dict:
    state = read_state(state_dir)
    return {"open": state.get("open") is True, "shippingIntakeCap": intake_cap(state_dir, now),
            "observedAt": state.get("observedAt"), "reason": state.get("reason"), "openPrCap": state.get("openPrCap"),
            "conditions": {name: {key: _obj(row).get(key) for key in ("ok", "detail", "target")}
                           for name, row in _obj(state.get("conditions")).items()}}


def tick(state_dir, *, now: float | None = None, spawn=None, env=None, host: str | None = None) -> dict:
    """From autoscale's apply tick on the owner host only: one detached refresh per REFRESH_S. Never raises."""
    env = os.environ if env is None else env
    now = time.time() if now is None else now
    host = socket.gethostname().split(".")[0] if host is None else host
    try:
        if env.get("LANES_SHIPPING_SCALE_GATE", "1").strip().lower() in ("0", "off", "false") or env.get("LANES_SELFTEST") == "1":
            return {"status": "off"}
        if host != env.get("CREDENTIALS_SPEND_OWNER", "gem").split(".")[0]:
            return {"status": "not-owner"}
        marker = Path(state_dir) / "shipping-scale-gate.started"
        try:
            started = float(marker.read_text())
        except (OSError, ValueError):
            started = 0.0
        if 0 <= now - started < REFRESH_S:
            return {"status": "fresh", "open": read_state(state_dir).get("open") is True}
        atomic_write_text(marker, str(now))
        (spawn or _spawn)([sys.executable, str(Path(__file__).resolve()), "refresh", "--state-dir", str(state_dir)], env)
        return {"status": "refreshing"}
    except Exception as error:  # noqa: BLE001 - the readout is never on dispatch's critical path
        return {"status": "error", "error": f"{type(error).__name__}: {error}"[:200]}


def _spawn(command: list[str], env) -> int:
    return subprocess.Popen(command, env=dict(env), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL, start_new_session=True).pid


def main(argv: list[str]) -> int:
    import argparse
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("command", choices=("refresh", "readout", "show"))
    parser.add_argument("--state-dir", default=os.environ.get("LANES_STATE", str(Path.home() / ".local/state/lanes")))
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    if args.command == "refresh":
        state = refresh(args.state_dir)
    elif args.command == "readout":
        now = time.time()
        state = advance(None, evaluate(collect(now), now), now)
    else:
        state = read_state(args.state_dir)
    sys.stdout.write(json.dumps(state, sort_keys=True, indent=1) + "\n" if args.json else readout(state))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
