"""JOV-8931: a fix claim for a relayed red check carries its dispatch stamps and ledger row.

Split out of test_lane_runner.py (size-500). The post-then-re-read race itself is pinned in
test_claim_budget.PostClaimRace.
"""
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lanes"))
import lane_runner as lane  # noqa: E402


class HourlyClaimTest(unittest.TestCase):
    head = "e48784352bee9034af4368612ca758b22229cf0c"
    now = 1_800_000_000

    def prior(self, kind, host, age, head=None):
        stamp = datetime.fromtimestamp(self.now - age, timezone.utc).isoformat()
        return f"🤖 lane claim kind={kind} sha={head or self.head} host={host} at={stamp}"

    def submit(self, kind, prior, code=0):
        self.posts = []

        def sh(args, **kwargs):
            if args[1:3] == ["pr", "comment"]:
                self.posts.append(args[-1])
            return SimpleNamespace(returncode=0, stdout="", stderr="")

        with tempfile.TemporaryDirectory() as tmp, \
                patch.object(lane, "lane_state_dir", return_value=Path(tmp)), \
                patch.object(lane, "sh", sh), patch.object(lane, "HOST", "gem"), \
                patch.object(lane.repair_budget, "budgeted", return_value=lambda args: {"code": code, "stdout": prior}), \
                patch.object(lane.pr_events, "claim_standing", return_value=(True, "claimed", 1)), \
                patch.object(lane.time, "time", return_value=self.now):
            return lane.post_claim(29745, self.head, kind)

    def test_recent_claim_prevents_a_post_even_from_the_same_host_or_another_kind(self):
        for kind in ("gate", "fix"):
            for other in ("gate", "fix"):
                for host in ("gem", "air"):
                    with self.subTest(kind=kind, other=other, host=host):
                        self.assertFalse(self.submit(kind, self.prior(other, host, 3599)))
                        self.assertEqual(self.posts, [])

    def test_read_failure_never_posts_and_the_window_is_per_head(self):
        for kind in ("gate", "fix"):
            for code, output in ((75, ""), (0, None), (0, "not a claim"),
                                 (0, self.prior("gate", "gem", 1).split(" at=")[0])):
                self.assertFalse(self.submit(kind, output, code=code))
                self.assertEqual(self.posts, [])
            self.assertTrue(self.submit(kind, self.prior("gate", "gem", 3600)))
            self.assertTrue(self.submit(kind, self.prior("fix", "gem", 1, "a" * 40)))

    def test_precharge_preserves_attempts_on_duplicate_or_unknown(self):
        pr = {"number": 29745, "headRefOid": self.head}
        for code, output in ((0, self.prior("gate", "gem", 2)), (0, self.prior("fix", "air", 2)),
                             (75, ""), (0, "invalid"), (0, "")):
            reply = json.dumps({"id": 1, "body": output}) if output.startswith("🤖") else output
            with self.subTest(code=code, output=output), tempfile.TemporaryDirectory() as tmp, \
                    patch.object(lane, "sh", return_value=SimpleNamespace(returncode=code, stdout=reply)), \
                    patch.object(lane.pr_events, "etag_cache_dir", return_value=None), \
                    patch.object(lane, "HOST", "gem"), patch.object(lane.time, "time", return_value=self.now):
                path = Path(tmp) / "fix-attempts.json"
                allowed = lane.pr_events.charge_reentry(lane, path, pr, {}, "devin", self.now)
                self.assertEqual(allowed, not code and not output)
                self.assertEqual(path.exists(), allowed)

    def test_a_racing_fix_loses_to_the_earlier_gate_even_on_its_own_host(self):
        rows = [{"id": 7, "body": self.prior("gate", "gem", 2)},
                {"id": 9, "body": self.prior("fix", "gem", 1) + " nonce=later"}]
        result = lane.pr_events.claim_order.standing(rows, self.head, "later", ("fix",), host="gem",
                                                     cap=3, now=self.now, ttl_s=3600)
        self.assertEqual(result, (False, "claimed-elsewhere", 9))
        self.assertIsNone(lane.pr_events.claim_order.comment_rows('{"body": "missing id"}'))

    def test_only_one_writer_wins_regardless_of_reread_order(self):
        rows = [{"id": 30, "body": self.prior("gate", "gem", 1) + " nonce=first"},
                {"id": 31, "body": self.prior("fix", "air", 1) + " nonce=second"}]
        for view in (rows, rows[::-1]):
            winners = [lane.pr_events.claim_order.standing(view, self.head, nonce, (kind,), host=host, cap=3,
                                                            now=self.now, ttl_s=3600)[0]
                       for nonce, kind, host in (("first", "gate", "gem"), ("second", "fix", "air"))]
            self.assertEqual(winners, [True, False])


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
