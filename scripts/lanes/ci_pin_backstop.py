"""Merge-queue backstop for open company-guards pin bump PRs."""

from __future__ import annotations

import subprocess
from typing import Callable

CI_PIN_BACKSTOP_ENROLL_AFTER_S = 300
CI_PIN_HEAD_PREFIX = "compounding/ci-pin-"
ENROLL_WORKFLOW = "merge-queue-green-enroll.yml"


def backstop_ci_pin_wake(
    supply: dict | None,
    now: float,
    run: Callable[..., subprocess.CompletedProcess],
    repo: str,
) -> dict | None:
    """Dispatch Green Enroll with compounding_jump when a ci-pin bump waited long enough."""
    rows = [
        (int(number), row)
        for number, row in (supply.get("prs") or {}).items()
        if row.get("bucket") == "CLEAN-unqueued"
        and str(row.get("headRef") or "").startswith(CI_PIN_HEAD_PREFIX)
        and isinstance(row.get("since"), (int, float))
        and now - row["since"] >= CI_PIN_BACKSTOP_ENROLL_AFTER_S
    ]
    if not rows:
        return None
    number, row = min(rows, key=lambda item: item[1]["since"])
    try:
        done = run(
            [
                "workflow",
                "run",
                ENROLL_WORKFLOW,
                "-R",
                repo,
                "--ref",
                "main",
                "-f",
                f"pr_number={number}",
                "-f",
                "compounding_jump=true",
            ],
            capture_output=True,
            text=True,
            timeout=60,
        )
        return {
            "at": now,
            "kind": "ci-pin",
            "pr": number,
            "waitedS": round(now - row["since"]),
            "ok": done.returncode == 0,
            "error": None if done.returncode == 0 else (done.stderr or done.stdout or "")[-160:],
        }
    except (OSError, subprocess.SubprocessError) as error:
        return {
            "at": now,
            "kind": "ci-pin",
            "pr": number,
            "waitedS": round(now - row["since"]),
            "ok": False,
            "error": str(error)[:160],
        }