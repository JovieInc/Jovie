"""JOV-8931: a fix claim for a relayed red check carries its dispatch stamps and ledger row.

Split out of test_lane_runner.py (size-500). The post-then-re-read race itself is pinned in
test_claim_budget.PostClaimRace.
"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lanes"))
import lane_runner as lane  # noqa: E402


class PostClaimStampsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.state = Path(self.tmp.name)

    def test_post_claim_appends_stamps_and_claim_row(self):
        self.state.mkdir(parents=True, exist_ok=True)
        ledger = self.state / "runs/red-dispatch.jsonl"
        ledger.parent.mkdir(parents=True, exist_ok=True)
        ledger.write_text(json.dumps({"schema": "jovie-lane-red-dispatch/v1", "status": "dispatched",
                                      "pr": 22868, "sha": "a" * 40, "runId": 987654, "runAttempt": 2,
                                      "redAt": "2026-10-23T18:27:30Z", "dispatchedAt": "2026-10-23T18:28:00Z",
                                      "claimAt": None}) + "\n")
        calls = []

        def fake_sh(args, **kwargs):
            calls.append(args)
            return SimpleNamespace(returncode=0, stdout="", stderr="")

        with patch.dict(os.environ, {"LANES_STATE": str(self.state)}), \
                patch.object(lane, "sh", fake_sh), \
                patch.object(lane.pr_events, "claim_standing", return_value=(True, "claimed", 1)), \
                patch.object(lane, "now_iso", return_value="2026-10-23T18:30:00Z"):
            self.assertIs(lane.post_claim(22868, "a" * 40, "fix"), True)
        body = next(call for call in calls if call[1:3] == ["pr", "comment"])[-1]  # after the JOV-INV-052 budget read
        self.assertIn("red_at=2026-10-23T18:27:30Z", body)
        self.assertIn("dispatched_at=2026-10-23T18:28:00Z", body)
        self.assertIn("claim_at=2026-10-23T18:30:00Z", body)
        rows = [json.loads(line) for line in ledger.read_text().splitlines() if line.strip()]
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[1]["status"], "claimed")
        # Collector join survives the claim row.
        self.assertEqual((rows[1]["pr"], rows[1]["sha"], rows[1]["runId"], rows[1]["runAttempt"]),
                         (22868, "a" * 40, 987654, 2))

    def test_post_claim_without_dispatch_row_unchanged(self):
        self.state.mkdir(parents=True, exist_ok=True)
        calls = []

        def fake_sh(args, **kwargs):
            calls.append(args)
            return SimpleNamespace(returncode=0, stdout="", stderr="")

        with patch.dict(os.environ, {"LANES_STATE": str(self.state)}), \
                patch.object(lane, "sh", fake_sh):
            lane.post_claim(22868, "a" * 40, "fix")
        self.assertNotIn("red_at=", calls[0][-1])
        self.assertFalse((self.state / "runs/red-dispatch.jsonl").exists())


if __name__ == "__main__":
    unittest.main()
