#!/usr/bin/env python3
"""Fail-loud factory events from lane controllers (jovie.factory-failure/v1)."""
from __future__ import annotations

import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

SCHEMA = "jovie.factory-failure/v1"


class EnrollWakeLimiter:
    """Caps merge-queue enroll workflow dispatches within one label_backlog landing."""

    __slots__ = ("limit", "used")

    def __init__(self, limit: int | None):
        self.limit = limit
        self.used = 0

    def blocked(self) -> bool:
        return self.limit is not None and self.used >= self.limit

    def dispatch(self, number: int, pr: dict, sh) -> bool | None:
        import pr_events as pe

        if pr.get("isDraft"):
            return None
        if self.blocked():
            return None
        self.used += 1
        return pe.wake_green_enroll(number, sh)


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def _run_url() -> str:
    server = os.environ.get("GITHUB_SERVER_URL", "https://github.com")
    repo = os.environ.get("GITHUB_REPOSITORY", "JovieInc/Jovie")
    run_id = os.environ.get("GITHUB_RUN_ID")
    if run_id:
        return f"{server}/{repo}/actions/runs/{run_id}"
    pr = os.environ.get("GITHUB_PR_NUMBER")
    if pr:
        return f"{server}/{repo}/pull/{pr}"
    return f"{server}/{repo}/actions"


def build_event(
    *,
    source: str,
    fingerprint: str,
    detail: str,
    severity: str = "P1",
    owner: str = "jovie-ci",
    link: str | None = None,
    first_seen: str | None = None,
    needs_tim: bool = False,
) -> dict:
    return {
        "schema": SCHEMA,
        "source": source,
        "severity": severity,
        "owner": owner,
        "link": link or _run_url(),
        "firstSeen": first_seen or datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "acked": False,
        "fingerprint": fingerprint,
        "needsTim": needs_tim,
        "detail": detail,
    }


def emit(event: dict, *, dry_run: bool | None = None) -> dict:
    """Return the emit result JSON; never raises on intake failure."""
    env = dict(os.environ)
    if dry_run is True:
        env.setdefault("REMEDIATION_INTAKE_DISABLED", "1")
    script = _repo_root() / "scripts" / "emit-factory-failure.mjs"
    proc = subprocess.run(
        [os.environ.get("NODE_BIN", "node"), str(script), json.dumps(event)],
        capture_output=True,
        text=True,
        env=env,
        timeout=120,
        check=False,
    )
    if proc.returncode not in (0, 2) or not proc.stdout.strip():
        return {"ok": False, "action": "emit-error", "stderr": (proc.stderr or "")[:500], "event": event}
    try:
        return {**json.loads(proc.stdout), "event": event}
    except json.JSONDecodeError:
        return {"ok": False, "action": "emit-parse-error", "stdout": proc.stdout[:500], "event": event}