"""Capy cross-family gate before bindings maintenance enqueue (JOV-18541)."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

_GATE = Path(__file__).resolve().parents[1] / "lib" / "lane-bindings-cross-family-enqueue.mjs"


def cross_family_allows_enqueue(binding, pr: dict) -> bool:
    script = binding.repo / "scripts/lib/lane-bindings-cross-family-enqueue.mjs"
    if not script.is_file():
        script = _GATE
    if not script.is_file():
        return False
    payload = json.dumps(
        {
            "repo": binding.slug,
            "number": pr["number"],
            "headRefName": pr.get("headRefName") or "",
            "headRefOid": pr.get("headRefOid") or "",
            "body": pr.get("body") or "",
            "authorLogin": pr.get("author") or "",
        }
    )
    return subprocess.run(
        ["node", str(script)],
        input=payload,
        cwd=str(binding.repo),
        capture_output=True,
        text=True,
        check=False,
    ).returncode == 0