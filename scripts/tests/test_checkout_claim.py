"""A lane that cannot check out must not claim, and must not charge a repair for that refusal.

These tests fail on origin/main: claim_adoptable_pr posts `lane claim kind=gate` before
add_worktree, CheckoutCapacityError is a harness-error, and the same head is claimed again.
"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

os.environ.setdefault("LANES_EXECUTION_BACKEND", "local-test")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lanes"))
import checkout_capacity as permits
import checkout_claim
import lane_runner as lane

HELD = {"admitted": False, "reason": "held", "fingerprint": "10:0:owner",
        "physical": 10, "outstanding": 0, "limit": 10}
UNREADABLE = {"admitted": False, "reason": "unreadable", "fingerprint": None,
              "physical": None, "outstanding": None, "limit": 10}
ROOM = {"admitted": True, "reason": "room", "fingerprint": "9:0:owner",
        "physical": 9, "outstanding": 0, "limit": 10}
CAP_ERROR = "Gem checkout cap held: 1032/10 directories"


def draft(number=7, sha="abc", name="devin/jov-1"):
    return {"number": number, "headRefOid": sha, "headRefName": name, "isDraft": True, "labels": []}


class CheckoutClaimTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.host = lane.Host(state=Path(self.tmp.name), repo=Path(self.tmp.name))
        self.posted = []

        def post(number, sha, kind):
            self.posted.append((number, sha, kind))
            return True

        self.post = post
        self.claim_patches = (
            patch.object(lane, "claimed_elsewhere", return_value=False),
            patch.object(lane, "post_claim", side_effect=post),
        )
        for item in self.claim_patches:
            item.start()
            self.addCleanup(item.stop)

    def test_limit_stays_ten(self):
        self.assertEqual(permits.LIMIT, 10)
        self.assertNotIn("checkout-capacity", lane.INFRA_PRECONDITION_REASONS)

    def test_held_posts_no_claim_over_repeated_passes(self):
        with patch.object(permits, "claim_room", return_value=dict(HELD), create=True):
            for _ in range(3):
                self.assertIsNone(lane.claim_adoptable_pr(self.host, "devin", [draft()]))
        self.assertEqual(self.posted, [])
        self.assertFalse((self.host.state / "verified.json").exists())

    def test_unreadable_on_gem_posts_no_claim(self):
        claim_room = getattr(permits, "claim_room", None)
        if claim_room is not None:
            with patch.object(permits, "enabled", return_value=True), \
                 patch.object(permits, "_gem_inventory", side_effect=permits.CheckoutCapacityError("mount")):
                room = claim_room()
            self.assertEqual(room["admitted"], False)
            self.assertEqual(room["reason"], "unreadable")
            self.assertIsNone(room["fingerprint"])
        with patch.object(permits, "claim_room", return_value=dict(UNREADABLE), create=True):
            self.assertIsNone(lane.claim_adoptable_pr(self.host, "devin", [draft()]))
            self.assertIsNone(lane.claim_red_pr(self.host, "devin", [draft()]))
        self.assertEqual(self.posted, [])

    def test_freed_posts_exactly_one_claim_and_the_run_can_proceed(self):
        picture = dict(HELD)

        def room(pid=None):
            return dict(picture)

        with patch.object(permits, "claim_room", side_effect=room, create=True):
            self.assertIsNone(lane.claim_adoptable_pr(self.host, "devin", [draft()]))
            self.assertIsNone(lane.claim_adoptable_pr(self.host, "devin", [draft()]))
            picture.update(ROOM)
            reservation = lane.claim_adoptable_pr(self.host, "devin", [draft()])
            self.assertIsNotNone(reservation)
            reservation.lock.release()
        self.assertEqual(self.posted, [(7, "abc", "gate")])

    def test_a_marked_head_is_skipped_until_the_picture_changes(self):
        picture = dict(ROOM)
        other = draft(8, "def", "devin/jov-2")
        with patch.object(permits, "claim_room", side_effect=lambda pid=None: dict(picture), create=True):
            note = getattr(checkout_claim, "note_unworked_checkout", None)
            if note:
                note(self.host, 7, "abc", "gate")
            reservation = lane.claim_adoptable_pr(self.host, "devin", [draft(), other])
            try:
                self.assertEqual(reservation.pr["number"], 8)
            finally:
                if reservation is not None:
                    reservation.lock.release()
            self.assertIsNone(lane.claim_adoptable_pr(self.host, "devin", [draft()]))
            picture["fingerprint"] = "8:0:owner"
            again = lane.claim_adoptable_pr(self.host, "devin", [draft()])
            try:
                self.assertEqual(again.pr["number"], 7)
            finally:
                if again is not None:
                    again.lock.release()
        self.assertEqual(self.posted, [(8, "def", "gate"), (7, "abc", "gate")])

    def test_race_after_the_check_does_not_loop(self):
        picture = dict(ROOM)

        def room(pid=None):
            return dict(picture)

        def refuse(*_args, **_kwargs):
            picture.update(admitted=False, reason="held", fingerprint="9:1:owner", outstanding=1)
            raise permits.CheckoutCapacityError(CAP_ERROR)

        live = {**draft(), "state": "OPEN", "isInMergeQueue": False}
        with patch.object(permits, "claim_room", side_effect=room, create=True):
            reservation = lane.claim_adoptable_pr(self.host, "devin", [draft()])
            self.assertIsNotNone(reservation)
            try:
                with patch.object(lane, "require_fix_target", return_value=live), \
                     patch.object(lane, "require_disk"), \
                     patch.object(lane, "sh", return_value=SimpleNamespace(returncode=0, stdout="", stderr="")), \
                     patch.object(lane, "add_worktree", side_effect=refuse), \
                     patch.object(lane, "remove_worktree", return_value=True):
                    receipt = lane._adopt_pr(self.host, "devin", draft(), reservation)
            finally:
                reservation.lock.release()
            self.assertEqual(receipt["verdict"], "disk-held")
            self.assertEqual(receipt["reasons"], [f"checkout-capacity:{CAP_ERROR}"])
            self.assertFalse((self.host.state / "verified.json").exists())
            mark = json.loads((self.host.state / checkout_claim.CHECKOUT_CLAIM_NAME).read_text())["7:abc"]
            self.assertEqual(mark["fingerprint"], "9:1:owner")
            picture.update(admitted=True, reason="room", fingerprint="9:1:owner")
            self.assertIsNone(lane.claim_adoptable_pr(self.host, "devin", [draft()]))
            self.assertIsNone(lane.claim_adoptable_pr(self.host, "devin", [draft()]))
            picture["fingerprint"] = "8:0:owner"
            again = lane.claim_adoptable_pr(self.host, "devin", [draft()])
            self.assertIsNotNone(again)
            again.lock.release()
        self.assertEqual(self.posted, [(7, "abc", "gate"), (7, "abc", "gate")])

    def test_other_hosts_claim_as_before(self):
        claim_room = getattr(permits, "claim_room", None)
        if claim_room is not None:
            with patch.object(permits, "enabled", return_value=False):
                self.assertIsNone(claim_room())
        with patch.object(permits, "claim_room", return_value=None, create=True):
            reservation = lane.claim_adoptable_pr(self.host, "devin", [draft()])
        self.assertEqual(reservation.pr["number"], 7)
        reservation.lock.release()
        self.assertEqual(self.posted, [(7, "abc", "gate")])

    def test_post_claim_refuses_when_the_host_cannot_check_out(self):
        calls = []

        def sh(args, **_kwargs):
            calls.append(args)
            return SimpleNamespace(returncode=0, stdout="", stderr="")

        self.claim_patches[1].stop()
        try:
            with patch.object(permits, "claim_room", return_value=dict(HELD), create=True), \
                 patch.object(lane, "sh", side_effect=sh):
                self.assertFalse(lane.post_claim(7, "abc", "gate"))
        finally:
            self.claim_patches[1].start()
        self.assertEqual(calls, [])

    def test_fix_refusal_refunds_without_a_cooldown(self):
        pr = {**draft(), "isDraft": False, "state": "OPEN", "isInMergeQueue": False,
              "isCrossRepository": False, "statusCheckRollup": []}
        (self.host.state / "fix-attempts.json").write_text(json.dumps(
            {"7": {"sha": "abc", "count": 1, "at": 1}}))
        with patch.object(lane, "require_fix_target", return_value=pr), \
             patch.object(lane, "infra_only_red", return_value=None), \
             patch.object(lane, "route_fix_red", return_value=None), \
             patch.object(lane, "require_disk"), \
             patch.object(lane, "sh", return_value=SimpleNamespace(returncode=0, stdout="", stderr="")), \
             patch.object(lane, "add_worktree", side_effect=permits.CheckoutCapacityError(CAP_ERROR)), \
             patch.object(permits, "claim_room", return_value=dict(HELD), create=True):
            receipt = lane._fix_red_pr(self.host, "devin", {"cmd": ["true"]}, pr)
        self.assertEqual(receipt["verdict"], "disk-held")
        self.assertEqual(receipt["reasons"], [f"checkout-capacity:{CAP_ERROR}"])
        self.assertEqual(receipt["attemptRefunded"], "checkout-capacity")
        attempt = json.loads((self.host.state / "fix-attempts.json").read_text())["7"]
        self.assertEqual(attempt["count"], 0)
        self.assertEqual(attempt["noWorkRefund"]["reason"], "checkout-capacity")
        self.assertFalse((self.host.state / "handoff-cooldown.json").exists())
        self.assertEqual(json.loads((self.host.state / checkout_claim.CHECKOUT_CLAIM_NAME).read_text())["7:abc"]["fingerprint"],
                         HELD["fingerprint"])

    def test_event_and_escalation_do_not_charge_when_checkout_is_held(self):
        charged = []
        pr = {**draft(), "isDraft": False, "isInMergeQueue": False, "eventKinds": ["red"],
              "statusCheckRollup": [{"conclusion": "FAILURE"}]}
        with self.subTest("event"), \
             patch.object(permits, "claim_room", return_value=dict(HELD), create=True), \
             patch.object(lane.pr_events, "preservation_reason", return_value=None), \
             patch.object(lane.pr_events, "in_scope", return_value=True), \
             patch.object(lane.pr_events, "needs_work", return_value=True), \
             patch.object(lane.pr_events, "spent", return_value=False), \
             patch.object(lane.pr_events, "in_flight", return_value=False), \
             patch.object(lane.pr_events, "owner_settling", return_value=None), \
             patch.object(lane.pr_events, "pr_breaker_open", return_value=False), \
             patch.object(lane.pr_events, "fixable_hold", return_value=True), \
             patch.object(lane.pr_events, "may_take", return_value=True), \
             patch.object(lane.pr_events, "fresh_reentry", side_effect=lambda _lane, row, _record: row), \
             patch.object(lane.pr_events, "current_repair_claim", return_value={}), \
             patch.object(lane.pr_events, "charge_reentry", side_effect=lambda *a, **k: charged.append("event") or False):
            self.assertIsNone(lane.pr_events.claim_event_pr(self.host, lane, "devin", [pr], 1_700_000_000))
            self.assertEqual(charged, [])
        (self.host.state / "fix-attempts.json").write_text(json.dumps({
            "7": {"count": 1, "sha": "abc", "pendingEscalation": {
                "lane": "devin", "dossier": "repair the red check", "head": "abc"}}}))
        (self.host.state / "held.json").write_text("{}")
        live = {**pr, "state": "OPEN", "isCrossRepository": False}
        with self.subTest("escalation"), \
             patch.object(permits, "claim_room", return_value=dict(HELD), create=True), \
             patch.object(lane, "claimed_elsewhere", return_value=False), \
             patch.object(lane, "require_fix_target", return_value=live), \
             patch.object(lane, "rung_blocker", return_value={}), \
             patch.object(lane, "pending_rung_disposition", return_value={"state": "eligible", "crossLaneDraft": False}), \
             patch.object(lane.remediation, "append_rung", side_effect=lambda record, **_k: dict(record)):
            self.assertIsNone(lane.claim_escalation_pr(self.host, "devin", [pr]))
        self.assertEqual(charged, [])
        self.assertFalse((self.host.state / "escalation.json").exists())
        self.assertIn("pendingEscalation", json.loads((self.host.state / "fix-attempts.json").read_text())["7"])


if __name__ == "__main__":
    unittest.main()
