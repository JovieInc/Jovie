#!/usr/bin/env python3
"""Clear stale lane labels that block merge-queue enrollment after a head greens.

api-budget: github-app-core 120/hr - at most two REST label deletes per green relay wake that clears stale poison or lane-fix-red
"""

import json
import re

ROLLUP_PAGES = 5
ROLLUP_PAGE_SIZE = 100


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
