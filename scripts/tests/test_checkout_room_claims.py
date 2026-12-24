"""JOV-17906: lanes read checkout room before a gate or fix claim, and a no-work gate run's
head is not claimed again until something material changes."""

import json
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from scripts.tests import test_lane_runner as lane_fixture

lane = lane_fixture.lane
setUpModule = lane_fixture.setUpModule
tearDownModule = lane_fixture.tearDownModule


class CheckoutRoomClaimTest(unittest.TestCase):
    """JOV-17906: a lane that cannot get a checkout claims nothing and charges nothing."""
    NOW = 1_800_000_000.0
    HELD = {"admitted": False, "reason": "Gem checkout cap held: 1032/10 directories", "token": "t-held"}

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.host = lane.Host(state=Path(self.tmp.name), repo=Path(self.tmp.name))
        self.room = dict(self.HELD)
        self.comments, self.posted = [], []
        room = patch.object(lane.checkout_capacity, "admission", side_effect=lambda: dict(self.room), create=True)
        room.start()
        self.addCleanup(room.stop)

    def red(self):
        return {"number": 9, "headRefOid": "a" * 40, "headRefName": "codex/jov-9-20261024", "state": "OPEN",
                "isDraft": False, "isCrossRepository": False, "isInMergeQueue": False, "mergeStateStatus": "CLEAN",
                "labels": [], "eventKinds": ["red"],
                "statusCheckRollup": [{"name": "unit", "status": "COMPLETED", "conclusion": "FAILURE"}]}

    def fix_claim(self, claimer):
        with patch("time.time", return_value=self.NOW), patch.object(lane, "load_providers", return_value={"codex": {}}), \
                patch.object(lane, "claimed_elsewhere", return_value=False), \
                patch.object(lane, "reconcile_fix_target", side_effect=lambda target: target), \
                patch.object(lane, "post_claim", side_effect=lambda number, sha, kind: self.posted.append((number, kind))):
            return claimer()

    def attempts(self):
        path = self.host.state / "fix-attempts.json"
        return json.loads(path.read_text()) if path.exists() else {}

    def test_polling_fix_claim_waits_for_room_without_charging(self):
        pr = self.red()
        for _ in range(3):
            self.assertIsNone(self.fix_claim(lambda: lane.claim_red_pr(self.host, "codex", [pr])))
        self.assertEqual((self.posted, self.attempts()), ([], {}), "no claim and no repair attempt without room")
        self.room = {"admitted": True, "reason": None, "token": "t-free"}
        self.assertEqual(self.fix_claim(lambda: lane.claim_red_pr(self.host, "codex", [pr]))["number"], 9)
        self.assertEqual(self.posted, [(9, "fix")])
        self.assertEqual(self.attempts()["9"]["count"], 1)

    def test_event_fix_claim_waits_for_room_without_charging(self):
        pr = self.red()
        self.assertIsNone(self.fix_claim(lambda: lane.pr_events.claim_event_pr(self.host, lane, "codex", [pr])))
        self.assertEqual((self.posted, self.attempts()), ([], {}))
        self.room = {"admitted": True, "reason": None, "token": "t-free"}
        self.assertEqual(self.fix_claim(lambda: lane.pr_events.claim_event_pr(self.host, lane, "codex", [pr]))["number"], 9)
        self.assertEqual(self.posted, [(9, "fix")])

    def gh(self, args, cwd=None, timeout=600, env=None, log=None, stream=False):
        if args[:2] == ["gh", "api"]:
            return SimpleNamespace(returncode=0, stdout="\n".join(json.dumps({"id": i, "body": c})
                                                                  for i, c in enumerate(self.comments)), stderr="")
        if args[:3] == ["gh", "pr", "comment"]:
            self.posted.append(args[-1])
            self.comments.append(args[-1])
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    def draft(self, head="h1"):
        return {"number": 5, "headRefOid": head, "headRefName": "devin/jov-1-20260926t0900", "isDraft": True,
                "labels": [], "url": "https://x/pull/5"}

    def gate_claim(self, draft):
        with patch.object(lane, "sh", side_effect=self.gh):
            claim = lane.claim_adoptable_pr(self.host, "devin", [draft])
        if claim is not None:
            self.addCleanup(claim.lock.release)
        return claim

    def test_capacity_frees_up_and_the_pr_is_claimed_once(self):
        draft = self.draft()
        for _ in range(5):  # Gem re-posted a gate claim every ~24 s while the cap was held
            self.assertIsNone(self.gate_claim(draft))
        self.assertEqual(self.posted, [], "a lane without a checkout posts no gate claim")
        self.room = {"admitted": True, "reason": None, "token": "t-free"}
        claim = self.gate_claim(draft)
        self.assertEqual(claim.pr["number"], 5)
        for _ in range(3):
            self.assertIsNone(self.gate_claim(draft))
        self.assertEqual(len(self.posted), 1)
        self.assertTrue(self.posted[0].startswith("🤖 lane claim kind=gate sha=h1"))

    def test_no_room_is_checked_before_the_gate_head_lock_is_kept(self):
        draft = self.draft()
        self.assertIsNone(self.gate_claim(draft))
        other = lane.reserve_gate(self.host, draft)
        self.assertIsNotNone(other, "a refused admission releases the exact-head gate lock")
        other.lock.release()

    def adopt(self, draft):
        # The real adopt path: Gem refuses the checkout permit inside add_worktree.
        refused = lane.checkout_capacity.CheckoutCapacityError("Gem checkout cap held: ten permits occupied")
        with patch.object(lane, "sh", side_effect=self.gh), patch.object(lane, "require_fix_target", side_effect=lambda pr, stage: pr), \
                patch.object(lane.checkout_capacity, "reserve", side_effect=refused), \
                patch.object(lane, "gate_pr") as gate, patch.object(lane, "install_dependencies") as install:
            claim = lane.claim_adoptable_pr(self.host, "devin", [draft])
            receipt = lane.adopt_pr(self.host, "devin", claim.pr, claim=claim)
        gate.assert_not_called()
        install.assert_not_called()
        return receipt

    def test_a_claimed_run_that_did_no_work_is_not_reclaimed_until_something_changes(self):
        self.room = {"admitted": True, "reason": None, "token": "t-1"}
        draft = self.draft()
        receipt = self.adopt(draft)  # room read free, another worker took the last permit first
        self.assertEqual(receipt["verdict"], "skipped")
        self.assertEqual(receipt["reasons"][0], "worktree-unavailable:Gem checkout cap held: ten permits occupied")
        self.assertEqual(len(self.posted), 1)
        for _ in range(3):
            self.assertIsNone(self.gate_claim(draft), "same head, same held checkouts: nothing material changed")
        self.assertEqual(len(self.posted), 1)
        self.room = {"admitted": True, "reason": None, "token": "t-2"}
        self.assertEqual(self.gate_claim(draft).pr["number"], 5, "a checkout freed: one more claim")
        self.assertEqual(len(self.posted), 2)

    def test_a_new_head_is_claimed_after_a_no_work_run(self):
        self.room = {"admitted": True, "reason": None, "token": "t-1"}
        self.adopt(self.draft())
        claim = self.gate_claim(self.draft(head="h2"))
        self.assertEqual(claim.pr["headRefOid"], "h2")
        self.assertTrue(self.posted[-1].startswith("🤖 lane claim kind=gate sha=h2"))

    def note(self, receipt):
        lane.gate_no_work.note(self.host.state, lane.update_json, self.draft(), receipt, lambda: self.room["token"])

    def test_an_unobservable_no_work_hold_expires(self):
        self.room = {"admitted": True, "reason": None, "token": None}
        self.note({"verdict": "disk-held", "reasons": ["adopt-checkout:low"]})
        self.assertTrue(lane.gate_no_work.holds(self.host.state, self.draft(), self.room, time.time()))
        self.assertFalse(lane.gate_no_work.holds(self.host.state, self.draft(), self.room,
                                                 time.time() + lane.gate_no_work.RETRY_S))

    def test_work_that_ran_leaves_no_hold_and_reads_no_inventory(self):
        self.room = None  # a token read here would raise
        for receipt in ({"verdict": "gate-timeout", "reasons": ["gate-timeout:2400s:x1"]},
                        {"verdict": "failed", "reasons": ["harness-error:OSError:x"]}, {"verdict": "landing"}):
            self.note(receipt)
        self.assertFalse((self.host.state / lane.gate_no_work.FILE).exists())

    def test_a_refused_fix_permit_is_an_unworked_refunded_attempt(self):
        # The fix run maps a refused permit to a skipped run; the existing refund then returns its charge.
        reason = "worktree-unavailable:Gem checkout cap held: 1032/10 directories"
        self.assertEqual(lane.unworked_fix_attempt({"verdict": "skipped", "reasons": [reason]}), reason)


if __name__ == "__main__":
    unittest.main()
