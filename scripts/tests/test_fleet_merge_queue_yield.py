"""Fleet merge-queue runner yield manifest (JOV-17159)."""

from __future__ import annotations

import json

from scripts.tests.test_agent_workflow_hygiene import REPO_ROOT, WORKFLOWS


def test_fleet_merge_queue_yield_manifest_matches_workflows() -> None:
    """Non-required fleet workflows must wire merge-queue-runner-yield."""
    manifest = json.loads(
        (REPO_ROOT / ".github/fleet-merge-queue-yield.json").read_text(
            encoding="utf-8"
        )
    )
    workflows = manifest["workflows"]
    for name in workflows:
        text = (WORKFLOWS / name).read_text(encoding="utf-8")
        assert "merge-queue-runner-yield" in text, name
        assert "merge-queue-yield" in text, name
    excluded = manifest["excluded"]
    for name in excluded:
        path = WORKFLOWS / name
        if not path.exists():
            continue
        text = path.read_text(encoding="utf-8")
        assert "merge-queue-runner-yield" not in text, name