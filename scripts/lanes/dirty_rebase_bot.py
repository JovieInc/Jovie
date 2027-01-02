#!/usr/bin/env python3
"""Bounded DIRTY/BEHIND auto-rebase: max 3 update attempts per PR per 24h, then exhausted + factory-failure.

api-budget: github-app-core 30/hr - at most three update-branch attempts plus issue comments per DIRTY/BEHIND PR per relay backfill
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Callable

from factory_failure_emit import build_event, emit
from fix_red_source_edits import GENERATED_RESOLVERS
from remediation import LOCKFILES

REPO = os.environ.get("GITHUB_REPOSITORY", "JovieInc/Jovie")
ATTEMPT_MARKER = re.compile(
    r"^🤖 dirty-rebase-attempt/v1 sha=([0-9a-f]{40}) outcome=(\S+)"
)
MAX_ATTEMPTS_24H = 3
WINDOW_S = 24 * 3600
BOT_LOGINS = frozenset({"jovie-bot[bot]", "github-actions[bot]", "symphony-app[bot]"})
SKIP_LABELS = frozenset(
    {
        "hold",
        "gated",
        "incident",
        "queue-deferred",
        "queue-poison",
        "lane-fix-red",
        "lane-fix-exhausted",
        "prod-blocking",
    }
)
GENERATED_PATHS = frozenset(GENERATED_RESOLVERS.keys())


def _run_gh(args: list[str]) -> SimpleNamespace:
    """GitHub REST via the shared client layer (external-api-guard contract)."""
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


def _since_iso(now: float) -> str:
    return datetime.fromtimestamp(now - WINDOW_S, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def list_attempts(number: int, *, now: float) -> list[dict]:
    read = _run_gh(
        ["api", f"repos/{REPO}/issues/{number}/comments?per_page=100&since={_since_iso(now)}"]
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
        if login not in {name.lower() for name in BOT_LOGINS}:
            continue
        body = row.get("body") or ""
        for line in body.splitlines():
            matched = ATTEMPT_MARKER.match(line.strip())
            if matched:
                attempts.append({"sha": matched.group(1), "outcome": matched.group(2)})
    return attempts


def record_attempt(number: int, sha: str, outcome: str) -> bool:
    stamp = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    body = f"🤖 dirty-rebase-attempt/v1 sha={sha} outcome={outcome} at={stamp}"
    return _run_gh(
        ["api", "-X", "POST", f"repos/{REPO}/issues/{number}/comments", "-f", f"body={body}"]
    ).returncode == 0


def conflict_class(paths: list[str]) -> str:
    names = {path for path in paths if isinstance(path, str) and path}
    if not names:
        return "semantic"
    if names <= LOCKFILES:
        return "lockfile-only"
    if names <= GENERATED_PATHS:
        return "generated-only"
    return "semantic"


def pull_conflict_paths(number: int) -> list[str] | None:
    read = _run_gh(["api", f"repos/{REPO}/pulls/{number}/files?per_page=100"])
    if read.returncode != 0:
        return None
    try:
        rows = json.loads(read.stdout or "[]")
    except (ValueError, TypeError):
        return None
    if not isinstance(rows, list):
        return None
    return [row.get("filename") for row in rows if isinstance(row, dict) and row.get("filename")]


def try_update_branch(number: int, head: str) -> tuple[bool, str]:
    import pr_events as pe

    result = _run_gh(
        [
            "api",
            "-X",
            "PUT",
            f"repos/{REPO}/pulls/{number}/update-branch",
            "-f",
            f"expected_head_sha={head}",
        ]
    )
    if result.returncode == 0:
        return True, "synced"
    return False, pe.sync_failure_reason(result)


def emit_rebase_exhausted(
    number: int,
    pr: dict,
    *,
    attempts: int,
    emitter: Callable[[dict], dict] | None = None,
) -> dict:
    head = pr.get("headRefOid") or "unknown"
    detail = (
        f"PR #{number} mergeStateStatus={pr.get('mergeStateStatus')} exhausted dirty-rebase guard: "
        f"{attempts} attempts in 24h on head {head[:12]}…; labeled lane-fix-exhausted."
    )
    event = build_event(
        source="pr-events:dirty-rebase-bot",
        fingerprint=f"factory-dirty-rebase-exhausted-{number}-{head[:12]}",
        detail=detail,
        severity="P1",
    )
    return (emitter or emit)(event)


def sweep_dirty_rebase(
    prs: list[dict],
    now: float,
    sh,
    *,
    emitter: Callable[[dict], dict] | None = None,
) -> list[tuple[int, str]]:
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
        if labels & SKIP_LABELS:
            continue
        merge = pr.get("mergeStateStatus")
        if merge not in {"DIRTY", "BEHIND"}:
            continue
        head = pr.get("headRefOid")
        if not head or not re.fullmatch(r"[0-9a-f]{40}", head):
            continue
        attempts = list_attempts(number, now=now)
        if len(attempts) >= MAX_ATTEMPTS_24H:
            if pe.PREFIX + pe.EXHAUSTED not in labels:
                if pe.add_label(number, pe.EXHAUSTED, sh):
                    outcomes.append((number, "lane-fix-exhausted"))
                result = emit_rebase_exhausted(number, pr, attempts=len(attempts), emitter=emitter)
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
            paths = pull_conflict_paths(number)
            if paths is None:
                outcomes.append((number, "dirty-rebase-skip-unreadable"))
                continue
            subtype = conflict_class(paths)
            if subtype in {"lockfile-only", "generated-only"}:
                if pe.PREFIX + "conflict" not in labels and pe.add_label(number, "conflict", sh):
                    outcomes.append((number, f"lane-fix-conflict-{subtype}"))
                continue
        ok, outcome = try_update_branch(number, head)
        record_attempt(number, head, outcome if ok else f"failed:{outcome}")
        outcomes.append((number, "dirty-rebase-synced" if ok else f"dirty-rebase-{outcome}"))
        if not ok:
            fresh = list_attempts(number, now=now)
            if len(fresh) >= MAX_ATTEMPTS_24H and pe.PREFIX + pe.EXHAUSTED not in labels:
                if pe.add_label(number, pe.EXHAUSTED, sh):
                    outcomes.append((number, "lane-fix-exhausted"))
                result = emit_rebase_exhausted(number, pr, attempts=len(fresh), emitter=emitter)
                outcomes.append(
                    (
                        number,
                        "factory-rebase-exhausted"
                        if result.get("ok") is not False
                        else "factory-rebase-exhausted-failed",
                    )
                )
        elif not pr.get("isDraft"):
            if pe.wake_green_enroll(number, sh):
                outcomes.append((number, "enroll-wake"))
            else:
                outcomes.append((number, "enroll-wake-failed"))
        time.sleep(0.05)
    return outcomes