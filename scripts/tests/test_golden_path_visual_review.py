"""Regression coverage for Golden Path visual review eligibility."""
import json
import os
import subprocess
import textwrap
from pathlib import Path

WORKFLOWS = Path(__file__).resolve().parents[2] / ".github" / "workflows"


def test_golden_path_visual_review_requires_complete_non_ui_push(tmp_path: Path) -> None:
    workflow = (WORKFLOWS / "golden-path.yml").read_text()
    step = workflow.split("      - name: Detect UI changes for the paid visual review\n", 1)[1]
    script = textwrap.dedent(step.split("        run: |\n", 1)[1].split("\n\n", 1)[0])
    event = tmp_path / "event.json"
    output = tmp_path / "github-output"
    non_ui = {"added": [], "modified": ["README.md"], "removed": []}
    cases = [
        ("push", {"commits": [non_ui]}, True),
        ("push", {"commits": [{"id": "changes-omitted"}]}, False),
        ("push", {"commits": [non_ui, {"id": "changes-omitted"}]}, False),
        ("push", {"commits": [{**non_ui, "removed": None}]}, False),
        ("push", {"commits": [{**non_ui, "added": ["packages/ui/button.tsx"]}]}, False),
        ("push", {"commits": [{**non_ui, "removed": ["apps/web/public/icon.svg"]}]}, False),
        ("push", {"commits": [{**non_ui, "modified": ["apps/web/lib/view.tsx"]}]}, False),
        ("push", {"commits": [{**non_ui, "modified": []}]}, False),
        ("push", {"commits": []}, False),
        ("push", {"commits": [non_ui] * 20}, False),
        ("workflow_dispatch", {"commits": [non_ui]}, False),
    ]
    for event_name, payload, skip_review in cases:
        event.write_text(json.dumps(payload))
        output.write_text("")
        subprocess.run(
            ["bash", "-c", script],
            check=True,
            env={
                **os.environ,
                "GITHUB_EVENT_NAME": event_name,
                "GITHUB_EVENT_PATH": str(event),
                "GITHUB_OUTPUT": str(output),
            },
        )
        assert output.read_text() == f"no_ui_diff={str(skip_review).lower()}\n", payload
