"""Independent remediation verifier (JOV-17524): the fixer never marks its own work verified."""
from __future__ import annotations

import importlib.util
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/lanes"))
spec = importlib.util.spec_from_file_location("remediation_verify", ROOT / "scripts/lanes/remediation_verify.py")
V = importlib.util.module_from_spec(spec)
sys.modules["remediation_verify"] = V
spec.loader.exec_module(V)
H0, H1, NOW = "a" * 40, "b" * 40, 1_800_000_000.0


def check(name, conclusion, at="2026-12-18T10:00:00Z", status="COMPLETED", run=7):
    return {"__typename": "CheckRun", "name": name, "status": status, "conclusion": conclusion,
            "completedAt": at, "checkSuite": {"workflowRun": {"databaseId": run}}}


def claim(sha=H0, host="gem", login="jovie-bot"):
    return {"author": {"login": login}, "createdAt": "2026-12-18T09:00:00Z",
            "body": f"🤖 lane claim kind=fix sha={sha} host={host} at=2026-12-18T09:00:00Z"}


def pr(comments, after, mergeable="MERGEABLE", merged=False):
    return {"repository": {"pullRequest": {
        "number": 42, "state": "OPEN", "isDraft": False, "merged": merged, "headRefOid": H1, "mergeable": mergeable,
        "isCrossRepository": False, "baseRefName": "main", "comments": {"nodes": comments},
        "commits": {"nodes": [{"commit": {"oid": H1, "statusCheckRollup": {"contexts": {"nodes": after}}}}]}}}}


class Reader:
    def __init__(self, data, before):
        self.data, self.before = data, before

    def __call__(self, query, **variables):
        if "pullRequest(number" in query:
            return self.data
        return {"repository": {"object": {"oid": H0, "statusCheckRollup": {"contexts": {"nodes": self.before}}}}}


class Writer:
    def __init__(self):
        self.calls = []

    def __call__(self, args, write=False):
        self.calls.append((args, write))
        return subprocess.CompletedProcess(args, 0, "{}", "")


class VerifyTest(unittest.TestCase):
    def run_verify(self, comments, before, after, **kw):
        writer = Writer()
        result = V.verify(42, apply=True, now=NOW, read=Reader(pr(comments, after, **kw), before), write=writer)
        return result, writer.calls

    def test_lane_green_requires_a_verdict_for_pr_ready(self):
        import remediation
        self.assertFalse(remediation._green({"statusCheckRollup": [check("PR Ready", "SKIPPED")]}))
        self.assertTrue(remediation._green({"statusCheckRollup": [check("PR Ready", "SUCCESS"),
                                                                   check("Optional", "SKIPPED")]}))

    def test_closed_skip_and_same_head_reopen_cannot_verify_a_repair(self):
        before = [check("PR Ready", "FAILURE")]
        skipped = [check("PR Ready", "SKIPPED")]
        for state in ("CLOSED", "MERGED", "OPEN"):
            data = pr([claim()], skipped, merged=state == "MERGED")
            data["repository"]["pullRequest"]["state"] = state
            writer = Writer()
            result = V.verify(42, apply=True, now=NOW, read=Reader(data, before), write=writer)
            self.assertNotIn(result["verdict"], ("pass", "fail"))
            self.assertEqual(writer.calls, [])
        fresh = check("PR Ready", "SUCCESS", at="2026-12-18T10:05:00Z")
        self.assertEqual(self.run_verify([claim()], before, skipped + [fresh])[0]["verdict"], "pass")

    def test_pass_when_the_failing_check_is_green_on_the_new_head(self):
        result, calls = self.run_verify([claim()], [check("PR Ready", "FAILURE")], [check("PR Ready", "SUCCESS")])
        self.assertEqual((result["verdict"], result["outcome"]), ("pass", "repaired"))
        self.assertEqual(len(calls), 1)
        args, write = calls[0]
        self.assertTrue(write, "the verdict is written with the verifier's own token")
        body = next(arg for arg in args if arg.startswith("body="))
        self.assertIn(f"from={H0} to={H1} verdict=pass outcome=repaired fixer=gem verifier=gha-remediation-verify", body)

    def test_fail_when_the_new_head_is_still_red_or_conflicting(self):
        result, _ = self.run_verify([claim()], [check("PR Ready", "FAILURE")], [check("PR Ready", "FAILURE")])
        self.assertEqual((result["verdict"], result["outcome"]), ("fail", "still-red"))
        result, _ = self.run_verify([claim()], [], [check("PR Ready", "SUCCESS")], mergeable="CONFLICTING")
        self.assertEqual((result["verdict"], result["outcome"]), ("fail", "conflicting"))

    def test_moving_the_red_to_another_required_check_is_not_a_repair(self):
        result, _ = self.run_verify([claim()], [check("PR Ready", "FAILURE")],
                                    [check("PR Ready", "SUCCESS"), check("PR Size Guard", "FAILURE")])
        self.assertEqual(result["verdict"], "fail")

    def test_pending_proof_posts_nothing_and_cancelled_proof_is_rerun(self):
        result, calls = self.run_verify([claim()], [check("PR Ready", "FAILURE")],
                                        [check("PR Ready", None, status="IN_PROGRESS")])
        self.assertEqual((result["verdict"], calls), ("pending", []))
        result, calls = self.run_verify([claim()], [check("PR Ready", "FAILURE")], [check("PR Ready", "CANCELLED", run=99)])
        self.assertEqual(result["verdict"], "rerun")
        self.assertEqual(calls[0][0][-1], f"repos/{V.REPO}/actions/runs/99/rerun-failed-jobs")

    def test_fixer_never_verifies_itself(self):
        result, calls = self.run_verify([claim(host=V.VERIFIER_HOST)], [check("PR Ready", "FAILURE")],
                                        [check("PR Ready", "SUCCESS")])
        self.assertEqual((result["verdict"], result["reason"], calls), ("refused", "fixer-is-verifier", []))

    def test_only_the_verifier_identity_counts_as_a_verdict(self):
        forged = {"author": {"login": "jovie-bot"}, "createdAt": "2026-12-18T11:00:00Z",
                  "body": f"{V.VERDICT_PREFIX}pr=42 from={H0} to={H1} verdict=pass fixer=gem"}
        self.assertEqual(V.verdicts([forged]), [])
        real = {**forged, "author": {"login": V.VERIFIER_LOGIN}}
        self.assertEqual(V.verdicts([real])[0]["verdict"], "pass")
        result, calls = self.run_verify([claim(), forged], [check("PR Ready", "FAILURE")], [check("PR Ready", "SUCCESS")])
        self.assertEqual(result["verdict"], "pass", "a forged verdict does not suppress the real one")
        result, calls = self.run_verify([claim(), real], [check("PR Ready", "FAILURE")], [check("PR Ready", "SUCCESS")])
        self.assertEqual((result["verdict"], calls), ("already-verified", []))

    def test_no_repair_until_the_head_moves_past_the_claim(self):
        result, calls = self.run_verify([claim(sha=H1)], [], [check("PR Ready", "SUCCESS")])
        self.assertEqual((result["verdict"], calls), ("no-repair", []))

    def test_released_claims_still_name_the_repair(self):
        released = {**claim(), "body": f"🤖 lane released kind=fix sha={H0} host=gha-swarm at=2026-12-18T09:30:00Z"}
        self.assertEqual(V.fix_claims([released])[0]["host"], "gha-swarm")

    def test_dry_run_writes_nothing(self):
        writer = Writer()
        result = V.verify(42, apply=False, now=NOW, write=writer,
                          read=Reader(pr([claim()], [check("PR Ready", "SUCCESS")]), [check("PR Ready", "FAILURE")]))
        self.assertEqual((result["verdict"], result["applied"], writer.calls), ("pass", False, []))


if __name__ == "__main__":
    unittest.main()
