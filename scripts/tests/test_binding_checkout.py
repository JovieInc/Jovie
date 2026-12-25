"""A binding lane at the checkout cap must not claim an issue or charge a repair.

These tests fail on origin/main: `_work_one` claims LYB-396, moves it to In Progress
and queues the claim comment before `run` calls `checkout_capacity.reserve`. A
disk-held run then returns the issue to Todo, and the next pass claims it again.
"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

os.environ.setdefault("LANES_EXECUTION_BACKEND", "local-test")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lanes"))
import checkout_capacity as permits
import checkout_claim
import lane_runner as lane

HELD = {"admitted": False, "reason": "held", "fingerprint": "10:0:owner",
        "physical": 10, "outstanding": 0, "limit": 10}
ROOM = {"admitted": True, "reason": "room", "fingerprint": "9:0:owner",
        "physical": 9, "outstanding": 0, "limit": 10}
CAP_ERROR = "Gem checkout cap held: 1032/10 directories"
RED = {"number": 396, "headRefName": "codex/lyb-396-20261011t000000", "headRefOid": "abc",
       "title": "t", "mergeStateStatus": "BLOCKED",
       "statusCheckRollup": [{"name": "iOS", "conclusion": "FAILURE"}],
       "committedAt": "2020-01-01T00:00:00Z"}


class Quiet:
    def __init__(self, *_args, **_kwargs):
        pass

    def __getattr__(self, _name):
        return lambda *_args, **_kwargs: None


class BindingCheckoutTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name)
        self.host = lane.Host(state=root / "state", repo=root / "jovie", linear_env=Path("unused"))
        self.host.state.mkdir()
        self.repo = root / "lyb"
        (self.repo / ".git").mkdir(parents=True)
        self.binding = lane.bindings.Binding(
            "LYB", self.repo, "JovieInc/LogYourBody", (), "github-required-checks")
        self.maintained = []
        real = lane.bindings.maintain

        def spy(*args, **kwargs):
            self.maintained.append(1)
            return real(*args, **kwargs)

        self.spy = spy

    def issue(self):
        item = lane.Issue("id-LYB-396", "LYB-396", "Fix LYB-396", "body", 2,
                          "2026-10-01T00:00:00Z", [])
        lane.linear_sync.apply(self.host.state, "LYB", [{
            "id": item.id, "identifier": item.identifier, "title": item.title,
            "description": item.description, "priority": item.priority,
            "createdAt": item.created_at, "updatedAt": "2026-10-11T00:00:00.000Z",
            "state": {"name": "Todo", "type": "unstarted"},
            "labels": {"pageInfo": {"hasNextPage": False}, "nodes": []}}])
        return item

    def work(self, prs, **patches):
        with patch.object(lane.bindings, "open_prs", return_value=prs), \
             patch.object(lane.bindings, "maintain", side_effect=self.spy), \
             patch.object(lane, "Linear", Quiet), \
             patch.object(lane, "sh", side_effect=AssertionError("network")):
            return lane.bindings.work(
                lane, self.host, "codex", {"cmd": ["true"], "model": "m"},
                bindings=[self.binding])

    def status(self):
        return json.loads((self.host.state / "bindings.json").read_text())["LYB"]

    def ledger_rows(self):
        path = self.host.state / "runs" / "ledger.jsonl"
        if not path.exists():
            return 0
        return len([line for line in path.read_text().splitlines() if line.strip()])

    def attempts(self):
        path = self.host.state / "bindings" / "LYB" / "fix-attempts.json"
        return json.loads(path.read_text()) if path.exists() else {}

    def test_limit_stays_ten(self):
        self.assertEqual(permits.LIMIT, 10)

    def test_held_issue_is_not_claimed_and_writes_no_ledger_row(self):
        self.issue()
        with patch.object(permits, "claim_room", return_value=dict(HELD), create=True):
            for _ in range(3):
                self.assertIsNone(self.work([]))
        self.assertEqual(self.maintained, [1, 1, 1])
        self.assertEqual(self.status()["outcome"], "checkout-capacity")
        self.assertEqual(self.status()["reason"], "held")
        self.assertIsNone(lane.linear_sync.claim_status(self.host.state, "id-LYB-396"))
        self.assertFalse((self.host.state / "linear" / "outbox.json").exists())
        self.assertEqual(self.ledger_rows(), 0)

    def test_held_repair_charges_no_attempt(self):
        with patch.object(permits, "claim_room", return_value=dict(HELD), create=True):
            for _ in range(3):
                self.assertIsNone(self.work([dict(RED)]))
        self.assertEqual(self.maintained, [1, 1, 1])
        self.assertEqual(self.status()["outcome"], "checkout-capacity")
        self.assertEqual(self.status()["pr"], 396)
        self.assertEqual(self.attempts(), {})
        self.assertEqual(self.ledger_rows(), 0)

    def _claims_when(self, room):
        self.issue()
        receipt = {"verdict": "pr-opened", "prUrl": "https://github.com/JovieInc/LogYourBody/pull/9"}
        with patch.object(permits, "claim_room", return_value=room, create=True), \
             patch.object(lane.bindings, "run", return_value=receipt) as ran:
            self.assertEqual(self.work([]), "pr-opened")
            self.assertEqual(ran.call_args.kwargs["issue"].identifier, "LYB-396")

    def test_room_still_claims(self):
        self._claims_when(dict(ROOM))

    def test_other_hosts_still_claim(self):
        self._claims_when(None)

    def test_issue_race_is_not_claimed_again_until_the_count_changes(self):
        self.issue()
        picture = dict(ROOM)

        def refuse(*_args, **_kwargs):
            picture.update(admitted=False, reason="held", fingerprint="9:1:owner", outstanding=1)
            raise permits.CheckoutCapacityError(CAP_ERROR)

        with patch.object(permits, "claim_room", side_effect=lambda pid=None: dict(picture), create=True), \
             patch.object(lane, "require_disk"), \
             patch.object(permits, "reserve", side_effect=refuse):
            self.assertEqual(self.work([]), "disk-held")
            self.assertEqual(self.ledger_rows(), 1)
            self.assertEqual(
                json.loads((self.host.state / checkout_claim.CHECKOUT_CLAIM_NAME).read_text())["issue:LYB-396"]["fingerprint"],
                "9:1:owner")
            picture.update(admitted=True, reason="room", fingerprint="9:1:owner")
            self.assertIsNone(self.work([]))
            self.assertIsNone(self.work([]))
            self.assertEqual(self.ledger_rows(), 1)
            self.assertEqual(self.status()["outcome"], "checkout-capacity")
            self.assertEqual(self.status()["reason"], "checkout-unworked")
            self.assertNotEqual(lane.linear_sync.claim_status(self.host.state, "id-LYB-396"), "active")
            picture["fingerprint"] = "8:0:owner"
            with patch.object(lane.bindings, "run", return_value={"verdict": "pr-opened", "prUrl": "x"}):
                self.assertEqual(self.work([]), "pr-opened")
        self.assertEqual(lane.linear_sync.claim_status(self.host.state, "id-LYB-396"), "active")

    def test_repair_race_refunds_and_does_not_charge_again_until_the_count_changes(self):
        picture = dict(ROOM)

        def refuse(*_args, **_kwargs):
            picture.update(admitted=False, reason="held", fingerprint="9:1:owner", outstanding=1)
            raise permits.CheckoutCapacityError(CAP_ERROR)

        with patch.object(permits, "claim_room", side_effect=lambda pid=None: dict(picture), create=True), \
             patch.object(lane, "require_disk"), \
             patch.object(permits, "reserve", side_effect=refuse):
            self.assertEqual(self.work([dict(RED)]), "disk-held")
            self.assertEqual(self.attempts()["LYB#396:abc"]["count"], 0)
            self.assertNotIn("setupFailedAt", self.attempts()["LYB#396:abc"])
            self.assertEqual(self.ledger_rows(), 1)
            picture.update(admitted=True, reason="room", fingerprint="9:1:owner")
            self.assertIsNone(self.work([dict(RED)]))
            self.assertIsNone(self.work([dict(RED)]))
            self.assertEqual(self.attempts()["LYB#396:abc"]["count"], 0)
            self.assertEqual(self.ledger_rows(), 1)
            self.assertEqual(self.status()["reason"], "checkout-unworked")
            picture["fingerprint"] = "8:0:owner"
            with patch.object(lane.bindings, "run", return_value={"verdict": "pushed"}):
                self.assertEqual(self.work([dict(RED)]), "pushed")
        self.assertEqual(self.attempts()["LYB#396:abc"]["count"], 1)


if __name__ == "__main__":
    unittest.main()
