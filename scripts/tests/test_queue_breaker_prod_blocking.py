"""Prod-blocking PRs must not be dequeued or re-held by lane-fix-red (JOV-17156)."""
from __future__ import annotations

import importlib.util
import json
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
NOW = 1_800_000_000.0


def iso(epoch):
    return datetime.fromtimestamp(epoch, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def load_breaker():
    lanes = ROOT / "scripts/lanes"
    if str(lanes) not in sys.path:
        sys.path.insert(0, str(lanes))
    spec = importlib.util.spec_from_file_location("queue_breaker", lanes / "queue_breaker.py")
    qb = importlib.util.module_from_spec(spec)
    sys.modules["queue_breaker"] = qb
    spec.loader.exec_module(qb)
    return qb


class ProdBlockingQueueBreakerTest(unittest.TestCase):
    def test_trips_skip_prod_blocking_label(self):
        qb = load_breaker()
        calls = []
        head = "a" * 40
        number = 42

        def run(args, **kwargs):
            calls.append(args)
            flat = " ".join(args)
            if "branch=main" in flat:
                return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps({"workflow_runs": []}))
            if "workflows/ci.yml/runs" in flat:
                if "status=success" in flat:
                    return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps({"workflow_runs": []}))
                rows = [
                    {"id": 10, "head_branch": f"gh-readonly-queue/main/pr-{number}-abc",
                     "conclusion": "failure", "updated_at": iso(NOW - 600), "head_sha": "s1"},
                    {"id": 11, "head_branch": f"gh-readonly-queue/main/pr-{number}-def",
                     "conclusion": "failure", "updated_at": iso(NOW - 900), "head_sha": "s2"},
                ]
                return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps({"workflow_runs": rows}))
            if "mergeQueue" in flat:
                node = {"state": "AWAITING_CHECKS", "pullRequest": {"id": "PR_X", "number": number, "headRefOid": head}}
                return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps(
                    {"data": {"repository": {"mergeQueue": {"entries": {"nodes": [node]}}}}}))
            if "/commits/" in flat:
                return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps(
                    {"commit": {"committer": {"date": iso(NOW - 4000)}}}))
            if f"/pulls/{number}" in flat:
                return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps(
                    {"state": "open", "head": {"sha": head}, "labels": [{"name": "prod-blocking"}]}))
            if "/jobs?per_page=100" in flat:
                jobs = [{"id": 9, "name": "Unit Tests (3/10)", "conclusion": "failure", "steps": []}]
                return SimpleNamespace(returncode=0, stderr="", stdout=json.dumps({"jobs": jobs}))
            if "/logs" in flat:
                return SimpleNamespace(returncode=0, stderr="", stdout="x\n##[error]FAIL tests/unit/a.test.ts > x\n")
            return SimpleNamespace(returncode=0, stderr="", stdout="{}")

        with tempfile.TemporaryDirectory() as raw:
            out = qb.sweep(Path(raw), run, NOW)
            self.assertIn(number, out.get("skipped-prod-blocking", []))
            self.assertNotIn(number, out["tripped"])
            flat = "\n".join(" ".join(c) for c in calls)
            self.assertNotIn("dequeuePullRequest", flat)


if __name__ == "__main__":
    unittest.main()