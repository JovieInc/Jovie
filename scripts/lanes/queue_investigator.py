"""Read-only Gem doctor sample. The doctor Tracker owns Linear delivery."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

from atomic_state import atomic_write_text

SCRIPT = Path(__file__).resolve().parents[1] / "factory" / "empty-queue-investigator.mjs"


def observe(state: Path, now: float, backlog: int | None, enabled: bool) -> dict:
    return {"emptyQueues": sample(state, now, backlog)} if enabled else {}


def sample(state: Path, now: float, backlog: int | None, run=subprocess.run) -> dict:
    path = state / "empty-queue-investigations.json"
    try:
        cached = json.loads(path.read_text())
        if 0 <= now - cached["observedAt"] < 900:
            return cached
    except (OSError, ValueError, KeyError, TypeError):
        pass
    try:
        result = run(["node", str(SCRIPT), str(backlog or 0)], capture_output=True,
                     text=True, timeout=90, check=True, cwd=SCRIPT.parents[2])
        report = json.loads(result.stdout)
    except (OSError, ValueError, subprocess.SubprocessError):
        report = {"failures": {}, "errors": ["empty-queue-sample"]}
    report["observedAt"] = now
    try:
        atomic_write_text(path, json.dumps(report))
    except OSError:
        pass
    return report


def combine(observation: dict, existing: dict) -> None:
    sample = (observation.get("sentinel") or {}).get("emptyQueues") or {}
    for repo, row in sample.get("failures", {}).items():
        key = f"throughput-queue-empty:{repo}"
        existing.pop(f"throughput-no-merge:{repo}", None)
        if repo == "JovieInc/Jovie":
            red = existing.get("throughput-queue-empty-red")
            existing.pop("throughput-queue-starved", None)
            if red:
                existing["throughput-queue-empty-red"] = f"{red}\n\n{row['investigation']}"
                continue
        existing[key] = row["investigation"]
