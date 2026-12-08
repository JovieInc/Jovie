#!/usr/bin/env python3
"""Clear stale lane labels that block merge-queue enrollment after a head greens."""


def clear_lane_fix_red(number: int, pr: dict, sh) -> bool:
    import pr_events as pe

    if pr.get("isCrossRepository") or str(pr.get("state", "OPEN")).upper() != "OPEN":
        return False
    if pe.LANE_FIX_RED not in {label.lower() for label in pe.label_names(pr)}:
        return False
    if pr.get("mergeStateStatus") not in pe.REQUIRED_GREEN and not pe.head_settled_green(number, sh):
        return False
    if pe.eject_held(pr.get("headRefOid"), sh) is not False:
        return False
    applier, labeled_at = pe.label_episode(number, pe.LANE_FIX_RED, sh)
    if applier != pe.RELAY_RED_LABELLER and not pe.bot_hold_outlived(
            applier, labeled_at, pr.get("headRefOid"), sh):
        return False
    deleted = sh(["gh", "api", "-X", "DELETE",
                  f"repos/{pe.REPO}/issues/{number}/labels/{pe.LANE_FIX_RED}"])
    return deleted.returncode == 0


def clear_queue_poison(number: int, pr: dict, now: float, sh) -> bool:
    import pr_events as pe

    labels = {label.lower() for label in pe.label_names(pr)}
    if pe.POISON_LABEL not in labels:
        return False
    if pr.get("isCrossRepository") or str(pr.get("state", "OPEN")).upper() != "OPEN":
        return False
    if pr.get("mergeStateStatus") not in pe.REQUIRED_GREEN and not pe.head_settled_green(number, sh):
        return False
    count = pe.queue_ejections(number, now, sh, head=pr.get("headRefOid"))
    if count is None or count >= 2:
        return False
    cleared = True
    for label in (pe.POISON_LABEL, pe.PREFIX + "dequeued"):
        if label not in labels:
            continue
        if sh(["gh", "api", "-X", "DELETE", f"repos/{pe.REPO}/issues/{number}/labels/{label}"]).returncode:
            cleared = False
    return cleared