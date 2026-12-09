#!/usr/bin/env python3
"""Clear stale lane labels that block merge-queue enrollment after a head greens.

api-budget: github-app-core 120/hr - at most two REST label deletes per green relay wake that clears stale poison or lane-fix-red
"""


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

    if pr.get("isCrossRepository") or str(pr.get("state", "OPEN")).upper() != "OPEN":
        return False
    if pe.LANE_FIX_RED not in {label.lower() for label in pe.label_names(pr)}:
        return False
    head = pr.get("headRefOid")
    if not head or (pr.get("mergeStateStatus") not in pe.REQUIRED_GREEN
                    and not pe.head_settled_green(number, head, sh)):
        return False
    applier, labeled_at = pe.label_episode(number, pe.LANE_FIX_RED, sh, expected_head=head)
    if not labeled_at:
        return False
    if applier != pe.RELAY_RED_LABELLER and not pe.bot_hold_outlived(applier, labeled_at, head, sh):
        return False
    if pe.eject_held(head, sh) is not False or pe._hold_receipt_logins(head, pe.FAILURE_HOLD_CONTEXT, sh) != set():
        return False
    return _delete_label(number, pe.LANE_FIX_RED)


def clear_queue_poison(number: int, pr: dict, now: float, sh) -> bool:
    import pr_events as pe

    labels = {label.lower() for label in pe.label_names(pr)}
    if pe.POISON_LABEL not in labels:
        return False
    if pr.get("isCrossRepository") or str(pr.get("state", "OPEN")).upper() != "OPEN":
        return False
    head = pr.get("headRefOid")
    if not head or (pr.get("mergeStateStatus") not in pe.REQUIRED_GREEN
                    and not pe.head_settled_green(number, head, sh)):
        return False
    count = pe.queue_ejections(number, now, sh, head=head)
    if count is None or count >= 2:
        return False
    cleared = True
    for label in (pe.POISON_LABEL, pe.PREFIX + "dequeued"):
        if label not in labels:
            continue
        if not _delete_label(number, label):
            cleared = False
    return cleared
