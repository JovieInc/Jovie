import importlib.util
import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import prod_errors as pe


class FakeSentry:
    def latest_trace(self, sid):
        return "Error: boom"

    def resolve(self, sid):
        pass


class FakeLinear:
    def __init__(self):
        self.created, self.comments = [], []
        self._state = "unstarted"

    def find_by_label(self, name, open_only=False):
        return next((c["id"] for c in self.created if name in c["labels"]), None)

    def create(self, title, body, labels, priority):
        self.created.append({"id": f"JOV-{len(self.created) + 1}", "title": title, "body": body,
                             "labels": labels, "p": priority})
        return self.created[-1]["id"]

    def comment(self, ident, body):
        self.comments.append((ident, body))

    def comment_bodies(self, ident, limit=30):
        bodies = [b for i, b in reversed(self.comments) if i == ident]
        return bodies[:limit]

    def state_type(self, ident):
        return self._state


class ClaimParkingTest(unittest.TestCase):
    """JOV-10504: a claim whose linked issue stays open and never gets a PR used to re-arm
    forever, posting 'Claim expired with no PR. Escalated ... re-arming claim.' every CLAIM_S.
    It must park after MAX_CLAIM_ESCALATIONS escalations and bind a later PR again."""

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.s, self.l, self.ledger, self.t = FakeSentry(), FakeLinear(), {}, time.time()

    def issue(self, **kw):
        base = {"id": "101", "title": "TypeError in track page release credits", "culprit": "app/[username]/[slug]",
                "userCount": 3, "count": 9, "firstSeen": pe.iso(self.t - 60), "lastSeen": pe.iso(self.t - 30)}
        return {**base, **kw}

    def expire(self, k):
        # The k-th expiry pass: past the (k-1)-th re-arm (each re-arm pushes claimExpiresAt
        # out by CLAIM_S, so k*(CLAIM_S+2) is always beyond it).
        pe.advance(self.ledger, self.l, self.s, [], self.t + k * (pe.CLAIM_S + 2), self.dir)

    def alerts(self):
        return [json.loads(x) for x in (self.dir / "alerts.jsonl").read_text().splitlines()]

    def test_claim_expiry_parks_after_max_escalations(self):
        pe.handle_issue(self.issue(), self.ledger, self.s, self.l, [], self.t, self.dir)
        cap = pe.MAX_CLAIM_ESCALATIONS
        for k in range(1, cap + 1):  # every expiry up to the cap re-arms and escalates once
            self.expire(k)
            self.assertEqual(self.ledger["101"]["status"], "claimed")
            self.assertEqual(self.ledger["101"]["escalations"], k)
        self.expire(cap + 1)  # one past the cap: park, do not re-arm, do not re-alert
        e = self.ledger["101"]
        self.assertEqual(e["status"], "parked")
        self.assertEqual(e["parkReason"], "claim-expired-cap")
        self.assertEqual(e["escalations"], cap + 1)
        self.assertEqual(e["parkedAt"], self.t + (cap + 1) * (pe.CLAIM_S + 2))
        self.assertTrue(any("Parking this claim" in c[1] for c in self.l.comments))
        self.assertEqual(sum(a["kind"] == "claim-parked" for a in self.alerts()), 1)
        self.assertEqual(sum(a["kind"] == "claim-expired" for a in self.alerts()), cap)
        # A parked entry must not re-enter the expiry comment loop: no further comments,
        # alerts or re-arms, however many sweeps pass with still no PR.
        comments, alerts, expiry = len(self.l.comments), len(self.alerts()), e["claimExpiresAt"]
        for k in range(cap + 2, cap + 5):
            self.expire(k)
        self.assertEqual(len(self.l.comments), comments)
        self.assertEqual(len(self.alerts()), alerts)
        self.assertEqual(self.ledger["101"]["claimExpiresAt"], expiry)
        self.assertEqual(self.ledger["101"]["status"], "parked")

    def test_parked_claim_binds_later_pr(self):
        pe.handle_issue(self.issue(), self.ledger, self.s, self.l, [], self.t, self.dir)
        ident = self.ledger["101"]["linear"]
        for k in range(1, pe.MAX_CLAIM_ESCALATIONS + 2):
            self.expire(k)
        self.assertEqual(self.ledger["101"]["status"], "parked")
        # A later OPEN fix PR unparks back to claimed and re-arms the claim window.
        at = self.t + 100 * (pe.CLAIM_S + 2)
        prs = [{"number": 424242, "title": f"fix: repair the credits TypeError ({ident})", "body": f"Refs {ident}.",
                "headRefName": "cursor/claim-expired-cap", "mergedAt": None}]
        pe.advance(self.ledger, self.l, self.s, prs, at, self.dir)
        e = self.ledger["101"]
        self.assertEqual(e["status"], "claimed")
        self.assertEqual(e["pr"], 424242)
        self.assertEqual(e["claimExpiresAt"], at + pe.CLAIM_S)
        self.assertTrue(e.get("parkedAt"))  # park history is kept for forensics, not wiped
        # The same PR merging deploys the unparked claim as usual.
        prs[0]["mergedAt"] = pe.iso(at + 60)
        pe.advance(self.ledger, self.l, self.s, prs, at + 120, self.dir)
        self.assertEqual(self.ledger["101"]["status"], "deployed")
        self.assertAlmostEqual(self.ledger["101"]["deployedAt"], at + 60, delta=1)  # iso() truncates to seconds

    def test_expired_claim_refiles_missing_issue_under_script_module_identity(self):
        # Load a second module identity as direct script execution does, without
        # running the network-backed CLI.
        spec = importlib.util.spec_from_file_location("prod_errors_as_script", pe.__file__)
        assert spec is not None and spec.loader is not None
        script = importlib.util.module_from_spec(spec)

        class MissingLinear(FakeLinear):
            def state_type(self, ident):
                raise script.LinearIssueMissing("Entity not found: Issue")

            def comment(self, ident, body):
                raise script.LinearIssueMissing("Entity not found: Issue")

        linear = MissingLinear()
        self.ledger["101"] = {"status": "claimed", "linear": "JOV-999", "claimExpiresAt": self.t - 1}
        with patch.dict(sys.modules, {spec.name: script}):
            spec.loader.exec_module(script)
            self.assertIsNot(script.LinearIssueMissing, pe.LinearIssueMissing)
            stale = script.advance(self.ledger, linear, self.s, [], self.t, self.dir)

        self.assertEqual(stale, 1)
        self.assertEqual(self.ledger["101"]["relinkedFrom"], "JOV-999")
        self.assertEqual(self.ledger["101"]["linear"], linear.created[0]["id"])
        self.assertEqual(self.ledger["101"]["claimExpiresAt"], self.t + script.CLAIM_S)

    def test_stand_down_notice_is_one_shot_even_if_status_reclaimed(self):
        # Canceled Linear + lost/reclaimed ledger status must not re-post stand-down notices
        # (JOV-10504 recurrence: four stand-downs on frozen lastSeen with no reopen receipt).
        pe.handle_issue(self.issue(), self.ledger, self.s, self.l, [], self.t, self.dir)
        self.l._state = "canceled"
        self.expire(1)
        self.assertEqual(self.ledger["101"]["status"], "closed")
        self.assertEqual(sum("standing the claim down" in c[1] for c in self.l.comments), 1)
        # Simulate competing writer / lost closed: status back to claimed with expired window.
        self.ledger["101"].update(status="claimed", claimExpiresAt=self.t)
        self.expire(2)
        self.assertEqual(self.ledger["101"]["status"], "closed")
        self.assertEqual(sum("standing the claim down" in c[1] for c in self.l.comments), 1)

    def test_park_notice_is_one_shot_after_false_reclaim(self):
        pe.handle_issue(self.issue(), self.ledger, self.s, self.l, [], self.t, self.dir)
        for k in range(1, pe.MAX_CLAIM_ESCALATIONS + 2):
            self.expire(k)
        self.assertEqual(sum("Parking this claim" in c[1] for c in self.l.comments), 1)
        park_alerts = sum(a["kind"] == "claim-parked" for a in self.alerts())
        # False reclaim (e.g. closed-unmerged PR used to unpark): status claimed again, escalations
        # still above cap → next expiry parks silently.
        self.ledger["101"].update(status="claimed", claimExpiresAt=self.t)
        self.expire(pe.MAX_CLAIM_ESCALATIONS + 3)
        self.assertEqual(self.ledger["101"]["status"], "parked")
        self.assertEqual(sum("Parking this claim" in c[1] for c in self.l.comments), 1)
        self.assertEqual(sum(a["kind"] == "claim-parked" for a in self.alerts()), park_alerts)

    def test_closed_unmerged_pr_does_not_unpark(self):
        pe.handle_issue(self.issue(), self.ledger, self.s, self.l, [], self.t, self.dir)
        ident = self.ledger["101"]["linear"]
        for k in range(1, pe.MAX_CLAIM_ESCALATIONS + 2):
            self.expire(k)
        self.assertEqual(self.ledger["101"]["status"], "parked")
        at = self.t + 100 * (pe.CLAIM_S + 2)
        prs = [{"number": 99, "title": f"wip ({ident})", "body": f"Refs {ident}.",
                "headRefName": "wip", "mergedAt": None, "closedAt": pe.iso(at - 10)}]
        pe.advance(self.ledger, self.l, self.s, prs, at, self.dir)
        self.assertEqual(self.ledger["101"]["status"], "parked")
        self.assertNotIn("pr", self.ledger["101"])


if __name__ == "__main__":
    unittest.main()
