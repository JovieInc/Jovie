#!/usr/bin/env python3
"""Clear stale lane labels that block merge-queue enrollment after a head greens.

api-budget: github-app-core 120/hr - at most two REST label deletes per green relay wake that clears stale poison or lane-fix-red.
"""

from __future__ import annotations

import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

from factory_failure_emit import build_event, emit as emit_factory_failure
from fix_red_source_edits import GENERATED_RESOLVERS
import remediation

ROLLUP_PAGES = 5
ROLLUP_PAGE_SIZE = 100


def _record_enroll_wake(outcomes: list, number: int, pr: dict, sh, limiter) -> None:
    import pr_events as pe

    woke = limiter.dispatch(number, pr, sh) if limiter is not None else pe.wake_green_enroll(number, sh)
    if woke is True:
        outcomes.append((number, "enroll-wake"))
    elif woke is False:
        outcomes.append((number, "enroll-wake-failed"))


def head_settled_green(number: int, expected_head: str, sh) -> str:
    import pr_events as pe

    latest, ids, seen = {}, set(), set()
    after = total = None
    for _ in range(ROLLUP_PAGES):
        read = pe.read_head_rollup(number, sh, after=after)
        try:
            response = json.loads(read.stdout)
            if read.returncode or response.get("errors"):
                return "rollup-unreadable"
            commits = response["data"]["repository"]["pullRequest"]["commits"]["nodes"]
            commit = commits[0]["commit"]
            contexts = commit["statusCheckRollup"]["contexts"]
            count, nodes, page = contexts["totalCount"], contexts["nodes"], contexts["pageInfo"]
        except (ValueError, KeyError, IndexError, TypeError, AttributeError):
            return "rollup-unreadable"
        if commit.get("oid") != expected_head:
            return "rollup-head-changed"
        if type(count) is not int or not 0 <= count <= ROLLUP_PAGES * ROLLUP_PAGE_SIZE:
            return "rollup-page-budget"
        if total is not None and count != total:
            return "rollup-total-changed"
        total = count
        if not isinstance(nodes, list) or len(nodes) > ROLLUP_PAGE_SIZE or not isinstance(page, dict):
            return "rollup-unreadable"
        for node in nodes:
            if not isinstance(node, dict) or not isinstance(node.get("id"), str) or not node["id"]:
                return "rollup-unreadable"
            if node["id"] in ids:
                return "rollup-duplicate-context"
            ids.add(node["id"])
            key = node.get("name") or node.get("context")
            at = node.get("completedAt") or node.get("startedAt") or node.get("createdAt") or ""
            state = str(node.get("conclusion") or node.get("state") or "").upper()
            if not isinstance(key, str) or not key or not isinstance(at, str):
                return "rollup-unreadable"
            if key.lower() in pe.NON_REQUIRED_CHECKS:
                continue
            if key not in latest or at > latest[key][0]:
                latest[key] = (at, state)
            elif at == latest[key][0] and state != latest[key][1]:
                latest[key] = (at, "")
        if page.get("hasNextPage") is False:
            if len(ids) != total:
                return "rollup-incomplete"
            states = [state for _, state in latest.values()]
            return "rollup-green" if "SUCCESS" in states and all(
                state in pe.PASSING_CHECK_STATES for state in states) else "rollup-not-green"
        if page.get("hasNextPage") is not True or not nodes or len(ids) >= total:
            return "rollup-incomplete"
        after = page.get("endCursor")
        if not isinstance(after, str) or not after or after in seen:
            return "rollup-cursor-invalid"
        seen.add(after)
    return "rollup-page-budget"


def _report(number, pr, label, reason):
    head = str(pr.get("headRefOid") or "")
    head = head if re.fullmatch(r"[0-9a-f]{40}", head) else "unknown"
    print(f"#{number} stale-label-decision head={head} label={label} reason={reason}")
    return reason == "cleared"


def report_candidates(number, pr, reason):
    import pr_events as pe

    labels = {label.lower() for label in pe.label_names(pr)}
    for label in (pe.LANE_FIX_RED, pe.POISON_LABEL):
        if label in labels:
            _report(number, pr, label, reason)


def _green_refusal(number, pr, sh):
    import pr_events as pe

    head = pr.get("headRefOid")
    if not head:
        return "missing-head"
    if pr.get("mergeStateStatus") not in pe.REQUIRED_GREEN:
        evidence = head_settled_green(number, head, sh)
        if evidence != "rollup-green":
            return evidence
    return None


def _delete_label(number: int, label: str) -> bool:
    import os
    import sys
    from pathlib import Path

    import lifecycle
    import pr_events as pe

    scripts = str(Path(__file__).resolve().parent.parent)
    if scripts not in sys.path:
        sys.path.insert(0, scripts)
    from apiclient.gh import default_run, run_gh

    def execute(argv, read_env):
        return default_run(argv, read_env, timeout=60, execute=lifecycle.run)

    args = ["api", "-X", "DELETE", f"repos/{pe.REPO}/issues/{number}/labels/{label}"]
    done = run_gh(args, priority="repair", env=dict(os.environ), run=execute, max_attempts=1, max_wait_ms=0)
    if done["code"] != 0:
        print(f"#{number} stale-label-delete-failed label={label} exit={done['code']}")
    return done["code"] == 0


def clear_lane_fix_red(number: int, pr: dict, sh) -> bool:  # noqa: ARG001 — reads use sh; deletes use budgeted gh
    import pr_events as pe

    label = pe.LANE_FIX_RED
    if label not in {name.lower() for name in pe.label_names(pr)}:
        return False
    if pr.get("isCrossRepository") or str(pr.get("state", "OPEN")).upper() != "OPEN":
        return _report(number, pr, label, "not-open-same-repo")
    if refusal := _green_refusal(number, pr, sh):
        return _report(number, pr, label, refusal)
    head = pr.get("headRefOid")
    applier, labeled_at = pe.label_episode(number, label, sh, expected_head=head)
    if not labeled_at:
        return _report(number, pr, label, "label-episode-unverified")
    if applier != pe.RELAY_RED_LABELLER and not pe.bot_hold_outlived(applier, labeled_at, head, sh):
        return _report(number, pr, label, "label-not-proven-stale")
    eject = pe.eject_held(head, sh)
    if eject is not False:
        return _report(number, pr, label, "exact-head-held" if eject else "hold-evidence-unreadable")
    receipt = pe._hold_receipt_logins(head, pe.FAILURE_HOLD_CONTEXT, sh)
    if receipt != set():
        return _report(number, pr, label, "exact-head-held" if receipt else "hold-evidence-unreadable")
    return _report(number, pr, label, "cleared" if _delete_label(number, label) else "delete-failed")


def clear_queue_poison(number: int, pr: dict, now: float, sh) -> bool:
    import pr_events as pe

    labels = {label.lower() for label in pe.label_names(pr)}
    if pe.POISON_LABEL not in labels:
        return False
    if pr.get("isCrossRepository") or str(pr.get("state", "OPEN")).upper() != "OPEN":
        return _report(number, pr, pe.POISON_LABEL, "not-open-same-repo")
    if refusal := _green_refusal(number, pr, sh):
        return _report(number, pr, pe.POISON_LABEL, refusal)
    count = pe.queue_ejections(number, now, sh, head=pr.get("headRefOid"))
    if count is None or count >= 2:
        return _report(number, pr, pe.POISON_LABEL, "ejection-evidence-unreadable" if count is None else "exact-head-poisoned")
    cleared = True
    for label in (pe.POISON_LABEL, pe.PREFIX + "dequeued"):
        if label not in labels:
            continue
        if not _delete_label(number, label):
            cleared = False
    return _report(number, pr, pe.POISON_LABEL, "cleared" if cleared else "delete-failed")


def lane_fix_red_proven_stale_for_ttl(number: int, pr: dict, sh) -> bool:
    import pr_events as pe

    label = pe.LANE_FIX_RED
    if label not in {name.lower() for name in pe.label_names(pr)}:
        return False
    if pr.get("isCrossRepository") or str(pr.get("state", "OPEN")).upper() != "OPEN":
        return False
    if _green_refusal(number, pr, sh):
        return False
    head = pr.get("headRefOid")
    applier, labeled_at = pe.label_episode(number, label, sh, expected_head=head)
    if not labeled_at:
        return False
    if applier != pe.RELAY_RED_LABELLER and not pe.bot_hold_outlived(applier, labeled_at, head, sh):
        return False
    return True


def lane_fix_red_dwell_s(number: int, pr: dict, sh, *, now: float) -> float | None:
    import pr_events as pe

    labels = {name.lower() for name in pe.label_names(pr)}
    if pe.LANE_FIX_RED not in labels:
        return None
    head = pr.get("headRefOid")
    if not head:
        return None
    _, labeled_at = pe.label_episode(number, pe.LANE_FIX_RED, sh, expected_head=head)
    if not labeled_at:
        return None
    labeled = pe.iso_ts(labeled_at)
    if labeled is None:
        return None
    return max(0.0, now - labeled)


def _lane_fix_red_stall_detail(number: int, pr: dict, dwell_s: float, *, ttl_min: int) -> str:
    head = pr.get("headRefOid", "")
    return (
        f"PR #{number} mergeStateStatus={pr.get('mergeStateStatus')} has carried lane-fix-red for "
        f"{round(dwell_s / 60)} min (TTL {ttl_min} min); head {head[:12]}… still blocks green enroll."
    )


def emit_lane_fix_red_stall(number: int, pr: dict, *, dwell_s: float, ttl_min: int, emitter=None) -> dict:
    head = pr.get("headRefOid") or "unknown"
    fingerprint = f"factory-lane-fix-red-stall-{number}-{head[:12]}"
    event = build_event(
        source="pr-events:lane-fix-red-ttl",
        fingerprint=fingerprint,
        detail=_lane_fix_red_stall_detail(number, pr, dwell_s, ttl_min=ttl_min),
        severity="P1",
    )
    return (emitter or emit_factory_failure)(event)


def scan_lane_fix_red_stalls(
    prs: list[dict],
    now: float,
    sh,
    *,
    emitter=None,
    emitted: set[str] | None = None,
    skip_numbers: set[int] | None = None,
    enroll_limiter=None,
):
    """Emit factory-failure once per (PR, head) when CLEAN + lane-fix-red exceeds GREEN_TTL_S."""
    import pr_events as pe

    ttl_s = pe.GREEN_TTL_S
    seen = emitted if emitted is not None else set()
    skip = skip_numbers or set()
    outcomes: list[tuple[int, str]] = []
    for pr in prs:
        number = pr.get("number")
        if not isinstance(number, int):
            continue
        if number in skip:
            continue
        labels = {name.lower() for name in pe.label_names(pr)}
        if pe.LANE_FIX_RED not in labels:
            continue
        if pr.get("isDraft") or pr.get("isCrossRepository") or str(pr.get("state", "OPEN")).upper() != "OPEN":
            continue
        if pr.get("mergeStateStatus") != "CLEAN":
            continue
        if not lane_fix_red_proven_stale_for_ttl(number, pr, sh):
            continue
        dwell = lane_fix_red_dwell_s(number, pr, sh, now=now)
        if dwell is None or dwell <= ttl_s:
            continue
        head = pr.get("headRefOid") or ""
        key = f"{number}:{head}"
        if key in seen:
            continue
        if enroll_limiter is not None and enroll_limiter.blocked():
            continue
        if pe.clear_stale_lane_fix_red(number, pr, sh):
            outcomes.append((number, "cleared-red-ttl"))
            _record_enroll_wake(outcomes, number, pr, sh, enroll_limiter)
            seen.add(key)
            continue
        result = emit_lane_fix_red_stall(
            number, pr, dwell_s=dwell, ttl_min=int(ttl_s // 60), emitter=emitter
        )
        seen.add(key)
        action = "factory-stall" if result.get("ok") is not False else "factory-stall-failed"
        outcomes.append((number, action))
        print(
            f"#{number} lane-fix-red-stall dwell={int(dwell)}s fingerprint="
            f"factory-lane-fix-red-stall-{number}-{head[:12]} emit={result.get('action')}"
        )
    return outcomes


DIRTY_REBASE_ATTEMPT_MARKER = re.compile(
    r"^🤖 dirty-rebase-attempt/v1 sha=([0-9a-f]{40}) outcome=(\S+)"
)
DIRTY_REBASE_MAX_ATTEMPTS_24H = 3
DIRTY_REBASE_WINDOW_S = 24 * 3600
DIRTY_REBASE_BOT_LOGINS = frozenset({"jovie-bot[bot]", "github-actions[bot]", "symphony-app[bot]"})
DIRTY_REBASE_SKIP_LABELS = frozenset(
    {"hold", "gated", "incident", "queue-deferred", "queue-poison", "prod-blocking"}
)
DIRTY_REBASE_GENERATED_PATHS = frozenset(GENERATED_RESOLVERS.keys())


def _dirty_rebase_run_gh(args: list[str]) -> SimpleNamespace:
    scripts = str(Path(__file__).resolve().parents[1])
    if scripts not in sys.path:
        sys.path.insert(0, scripts)
    from apiclient.gh import run_gh

    done = run_gh(list(args), priority="repair")
    return SimpleNamespace(
        returncode=done["code"],
        stdout=done.get("stdout") or "",
        stderr=done.get("stderr") or "",
    )


def _dirty_rebase_since_iso(now: float) -> str:
    return datetime.fromtimestamp(now - DIRTY_REBASE_WINDOW_S, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def dirty_rebase_list_attempts(number: int, *, now: float) -> list[dict]:
    import pr_events as pe

    read = _dirty_rebase_run_gh(
        ["api", f"repos/{pe.REPO}/issues/{number}/comments?per_page=100&since={_dirty_rebase_since_iso(now)}"]
    )
    if read.returncode != 0:
        return []
    try:
        rows = json.loads(read.stdout or "[]")
    except (ValueError, TypeError):
        return []
    attempts = []
    for row in rows if isinstance(rows, list) else []:
        login = ((row.get("user") or {}).get("login") or "").lower()
        if login not in {name.lower() for name in DIRTY_REBASE_BOT_LOGINS}:
            continue
        body = row.get("body") or ""
        for line in body.splitlines():
            matched = DIRTY_REBASE_ATTEMPT_MARKER.match(line.strip())
            if matched:
                attempts.append({"sha": matched.group(1), "outcome": matched.group(2)})
    return attempts


def dirty_rebase_record_attempt(number: int, sha: str, outcome: str) -> bool:
    import pr_events as pe

    stamp = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    body = f"🤖 dirty-rebase-attempt/v1 sha={sha} outcome={outcome} at={stamp}"
    return _dirty_rebase_run_gh(
        ["api", "-X", "POST", f"repos/{pe.REPO}/issues/{number}/comments", "-f", f"body={body}"]
    ).returncode == 0


def dirty_rebase_conflict_class(paths: list[str]) -> str:
    names = {path for path in paths if isinstance(path, str) and path}
    if not names:
        return "semantic"
    if names <= remediation.LOCKFILES:
        return "lockfile-only"
    if names <= DIRTY_REBASE_GENERATED_PATHS:
        return "generated-only"
    return "semantic"


def dirty_rebase_pull_conflict_paths(number: int) -> list[str] | None:
    import pr_events as pe

    read = _dirty_rebase_run_gh(["api", f"repos/{pe.REPO}/pulls/{number}/files?per_page=100"])
    if read.returncode != 0:
        return None
    try:
        rows = json.loads(read.stdout or "[]")
    except (ValueError, TypeError):
        return None
    if not isinstance(rows, list):
        return None
    return [row.get("filename") for row in rows if isinstance(row, dict) and row.get("filename")]


def dirty_rebase_try_update_branch(number: int, head: str) -> tuple[bool, str]:
    import pr_events as pe

    result = _dirty_rebase_run_gh(
        [
            "api",
            "-X",
            "PUT",
            f"repos/{pe.REPO}/pulls/{number}/update-branch",
            "-f",
            f"expected_head_sha={head}",
        ]
    )
    if result.returncode == 0:
        return True, "synced"
    return False, pe.sync_failure_reason(result)


def emit_dirty_rebase_exhausted(number: int, pr: dict, *, attempts: int, emitter=None) -> dict:
    head = pr.get("headRefOid") or "unknown"
    detail = (
        f"PR #{number} mergeStateStatus={pr.get('mergeStateStatus')} exhausted dirty-rebase guard: "
        f"{attempts} attempts in 24h on head {head[:12]}…; labeled lane-fix-exhausted."
    )
    event = build_event(
        source="pr-events:dirty-rebase-guard",
        fingerprint=f"factory-dirty-rebase-exhausted-{number}-{head[:12]}",
        detail=detail,
        severity="P1",
    )
    return (emitter or emit_factory_failure)(event)


def sweep_dirty_rebase(prs: list[dict], now: float, sh, *, emitter=None, enroll_limiter=None):
    import pr_events as pe

    outcomes: list[tuple[int, str]] = []
    for pr in prs:
        number = pr.get("number")
        if not isinstance(number, int):
            continue
        if pr.get("isDraft") or pr.get("isCrossRepository") or pr.get("isInMergeQueue"):
            continue
        if str(pr.get("state", "OPEN")).upper() != "OPEN":
            continue
        labels = {name.lower() for name in pe.label_names(pr)}
        blocked = DIRTY_REBASE_SKIP_LABELS | {pe.LANE_FIX_RED, pe.PREFIX + pe.EXHAUSTED}
        if labels & blocked:
            continue
        merge = pr.get("mergeStateStatus")
        if merge not in {"DIRTY", "BEHIND"}:
            continue
        head = pr.get("headRefOid")
        if not head or not re.fullmatch(r"[0-9a-f]{40}", head):
            continue
        attempts = dirty_rebase_list_attempts(number, now=now)
        if len(attempts) >= DIRTY_REBASE_MAX_ATTEMPTS_24H:
            if pe.PREFIX + pe.EXHAUSTED not in labels:
                if pe.add_label(number, pe.EXHAUSTED, sh):
                    outcomes.append((number, "lane-fix-exhausted"))
                result = emit_dirty_rebase_exhausted(number, pr, attempts=len(attempts), emitter=emitter)
                outcomes.append(
                    (
                        number,
                        "factory-rebase-exhausted"
                        if result.get("ok") is not False
                        else "factory-rebase-exhausted-failed",
                    )
                )
            continue
        if merge == "DIRTY":
            paths = dirty_rebase_pull_conflict_paths(number)
            if paths is None:
                outcomes.append((number, "dirty-rebase-skip-unreadable"))
                continue
            subtype = dirty_rebase_conflict_class(paths)
            if subtype in {"lockfile-only", "generated-only"}:
                if pe.PREFIX + "conflict" not in labels and pe.add_label(number, "conflict", sh):
                    outcomes.append((number, f"lane-fix-conflict-{subtype}"))
                continue
        ok, outcome = dirty_rebase_try_update_branch(number, head)
        dirty_rebase_record_attempt(number, head, outcome if ok else f"failed:{outcome}")
        outcomes.append((number, "dirty-rebase-synced" if ok else f"dirty-rebase-{outcome}"))
        if not ok:
            fresh = dirty_rebase_list_attempts(number, now=now)
            if len(fresh) >= DIRTY_REBASE_MAX_ATTEMPTS_24H and pe.PREFIX + pe.EXHAUSTED not in labels:
                if pe.add_label(number, pe.EXHAUSTED, sh):
                    outcomes.append((number, "lane-fix-exhausted"))
                result = emit_dirty_rebase_exhausted(number, pr, attempts=len(fresh), emitter=emitter)
                outcomes.append(
                    (
                        number,
                        "factory-rebase-exhausted"
                        if result.get("ok") is not False
                        else "factory-rebase-exhausted-failed",
                    )
                )
        elif not pr.get("isDraft"):
            _record_enroll_wake(outcomes, number, pr, sh, enroll_limiter)
        time.sleep(0.05)
    return outcomes
