#!/usr/bin/env python3
"""Bounded lane-fix-red TTL: clear required-green heads, wake enroll, fail-loud on stalls."""
from __future__ import annotations

import os
from typing import Callable

from factory_failure_emit import build_event, emit

REPO = os.environ.get("GITHUB_REPOSITORY", "JovieInc/Jovie")


def _iso_ts(stamp: str | None) -> float | None:
    import pr_events as pe

    return pe.iso_ts(stamp)


def lane_fix_red_dwell_s(number: int, pr: dict, sh, *, now: float) -> float | None:
    """Seconds the current head has carried lane-fix-red, or None when unproven."""
    import pr_events as pe

    label = pe.LANE_FIX_RED
    labels = {name.lower() for name in pe.label_names(pr)}
    if label not in labels:
        return None
    head = pr.get("headRefOid")
    if not head:
        return None
    _, labeled_at = pe.label_episode(number, label, sh, expected_head=head)
    if not labeled_at:
        return None
    labeled = _iso_ts(labeled_at)
    if labeled is None:
        return None
    return max(0.0, now - labeled)


def stall_detail(number: int, pr: dict, dwell_s: float, *, ttl_min: int) -> str:
    head = pr.get("headRefOid", "")
    return (
        f"PR #{number} mergeStateStatus={pr.get('mergeStateStatus')} has carried lane-fix-red for "
        f"{round(dwell_s / 60)} min (TTL {ttl_min} min); head {head[:12]}… still blocks green enroll."
    )


def emit_lane_fix_red_stall(
    number: int,
    pr: dict,
    *,
    dwell_s: float,
    ttl_min: int,
    emitter: Callable[[dict], dict] | None = None,
) -> dict:
    head = pr.get("headRefOid") or "unknown"
    fingerprint = f"factory-lane-fix-red-stall-{number}-{head[:12]}"
    event = build_event(
        source="pr-events:lane-fix-red-ttl",
        fingerprint=fingerprint,
        detail=stall_detail(number, pr, dwell_s, ttl_min=ttl_min),
        severity="P1",
    )
    send = emitter or emit
    return send(event)


def scan_lane_fix_red_stalls(
    prs: list[dict],
    now: float,
    sh,
    *,
    emitter: Callable[[dict], dict] | None = None,
    emitted: set[str] | None = None,
) -> list[tuple[int, str]]:
    """Emit factory-failure once per (PR, head) when CLEAN + lane-fix-red exceeds GREEN_TTL_S."""
    import pr_events as pe

    ttl_s = pe.GREEN_TTL_S
    seen = emitted if emitted is not None else set()
    outcomes: list[tuple[int, str]] = []
    for pr in prs:
        number = pr.get("number")
        if not isinstance(number, int):
            continue
        labels = {name.lower() for name in pe.label_names(pr)}
        if pe.LANE_FIX_RED not in labels:
            continue
        if pr.get("isDraft") or pr.get("isCrossRepository") or str(pr.get("state", "OPEN")).upper() != "OPEN":
            continue
        if pr.get("mergeStateStatus") != "CLEAN":
            continue
        dwell = lane_fix_red_dwell_s(number, pr, sh, now=now)
        if dwell is None or dwell <= ttl_s:
            continue
        head = pr.get("headRefOid") or ""
        key = f"{number}:{head}"
        if key in seen:
            continue
        # Still labeled after TTL: either clear failed or was skipped (wake-cap, holds).
        if pe.clear_stale_lane_fix_red(number, pr, sh):
            outcomes.append((number, "cleared-red-ttl"))
            if not pr.get("isDraft") and pe.wake_green_enroll(number, sh):
                outcomes.append((number, "enroll-wake"))
            else:
                outcomes.append((number, "enroll-wake-failed"))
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