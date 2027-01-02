#!/usr/bin/env python3

from __future__ import annotations

import importlib.util
import os
import pathlib
import subprocess
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[3]
GATE = ROOT / "scripts/fleet-gate/gem-priority-gate.py"
SPEC = importlib.util.spec_from_file_location("gem_priority_gate", GATE)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"could not load {GATE}")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)

MAIN_SHA = "a3eeefdd4dc681d1c9b5b4385720d661f5129137"


class ObserveMainOptionalPaginationTests(unittest.TestCase):
    def test_survives_optional_check_run_page_failure(self):
        """52666617984: optional page-2 gh error must not block CI job fallback."""
        calls: list[str] = []

        def github_response(_repo: str, endpoint: str):
            calls.append(endpoint)
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {"state": "success"}
            if "check_name=Main%20Release%20Ready" in endpoint:
                return {"total_count": 0, "check_runs": []}
            if endpoint == f"commits/{MAIN_SHA}/check-runs?per_page=100&page=1":
                return {
                    "check_runs": [
                        {"name": f"noise-{index}", "conclusion": "success"}
                        for index in range(100)
                    ]
                }
            if endpoint == f"commits/{MAIN_SHA}/check-runs?per_page=100&page=2":
                raise subprocess.CalledProcessError(
                    1, ["gh", "api"], "HTTP/2.0 502 Bad Gateway\r\n\r\n", "gh: HTTP 502"
                )
            if endpoint.startswith("actions/runs?"):
                return {
                    "workflow_runs": [
                        {
                            "id": 33549740322,
                            "path": ".github/workflows/ci.yml",
                            "head_sha": MAIN_SHA,
                            "event": "push",
                        }
                    ]
                }
            if endpoint.startswith("actions/runs/33549740322/jobs"):
                return {
                    "jobs": [
                        {
                            "name": "Main Release Ready",
                            "status": "completed",
                            "conclusion": "success",
                        }
                    ]
                }
            if endpoint.startswith("actions/artifacts?"):
                return {"artifacts": []}
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        with (
            mock.patch.dict(os.environ, {"FLEET_GATE_RELEASE_READY_POLL_SECONDS": "0"}),
            mock.patch.object(MODULE, "gh_json", side_effect=github_response),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "green")
        self.assertTrue(
            any("check-runs?per_page=100&page=2" in endpoint for endpoint in calls)
        )


if __name__ == "__main__":
    unittest.main()