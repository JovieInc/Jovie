"""Cap B twin of scripts/lib/ci-pr-class.mjs. One Node classifier, no second list."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

CLASSIFIER = Path(__file__).resolve().parents[1] / "lib" / "ci-pr-class.mjs"


def _subject(pr: dict | None) -> dict:
    pr = pr or {}
    files = pr.get("files") or []
    if files and isinstance(files[0], dict):
        files = [item.get("path") or item.get("filename") for item in files]
    return {
        "title": pr.get("title") or "",
        "branch": pr.get("headRefName") or pr.get("branch") or "",
        "files": [path for path in files if path],
        "changedFiles": pr.get("changedFiles"),
    }


def classify_many(prs: list[dict] | None) -> list[bool]:
    """True for each CI-class PR. Classifier failure counts every PR (fail closed)."""
    rows = list(prs or [])
    if not rows:
        return []
    try:
        result = subprocess.run(
            ["node", str(CLASSIFIER), "--batch"],
            input=json.dumps([_subject(pr) for pr in rows]),
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        flags = json.loads(result.stdout) if result.returncode == 0 else None
        if isinstance(flags, list) and len(flags) == len(rows):
            return [flag is True for flag in flags]
    except (OSError, ValueError, subprocess.TimeoutExpired):
        pass
    return [False] * len(rows)


def automated_ci_pr(pr: dict | None) -> bool:
    flags = classify_many([pr or {}])
    return bool(flags and flags[0])


def without_ci(prs: list[dict]) -> list[dict]:
    flags = classify_many(prs)
    return [pr for pr, skip in zip(prs, flags) if not skip]
