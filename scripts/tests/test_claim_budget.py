"""JOV-17473: Linear-key claims at pr-open, the per-head repair budget and the claim ratchet.

Run with:
    python3 -m unittest scripts.tests.test_claim_budget -v
"""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "scripts/lanes"))
import claim_ratchet  # noqa: E402
import lane_runner as runner  # noqa: E402
import pr_events  # noqa: E402
import pr_wip  # noqa: E402

HEALTHY = {"allowed": True, "known": True, "reason": "within-capacity", "blockers": [], "unknown": []}
POLICY = {"minCap": 2, "defaultCap": 3, "caps": {"codex": 2}, "exemptProducers": ["tim", "dependabot"],
          "linearKeyExemptProducers": ["tim", "dependabot", "automation"]}
HEAD = "a" * 40


def open_pr(number, branch, *, title="", body="", base="main", created="2026-12-01T00:00:00Z"):
    return {"number": number, "headRefName": branch, "baseRefName": base, "title": title, "body": body,
            "createdAt": created, "labels": []}


def claim(sha, kind="fix", host="gem"):
    return f"🤖 lane claim kind={kind} sha={sha} host={host} at=2026-12-17T00:00:00Z"


class LinearKeyOf(unittest.TestCase):
    def test_marker_then_branch_then_title_and_never_prose(self):
        self.assertEqual(pr_wip.linear_key_of(open_pr(1, "x", body="<!-- linear-claim-key: JOV-9 -->")), "JOV-9")
        self.assertEqual(pr_wip.linear_key_of(open_pr(1, "capy/jov-17473-claims", title="JOV-1")), "JOV-17473")
        self.assertEqual(pr_wip.linear_key_of(open_pr(1, "codex/fix", title="fix: thing (JOV-42)")), "JOV-42")
        self.assertIsNone(pr_wip.linear_key_of(open_pr(1, "codex/fix", title="fix", body="Related to JOV-5")))
        self.assertIsNone(pr_wip.linear_key_of(open_pr(1, "codex/utf-8", title="handle UTF-8 names")))


class LinearAdmission(unittest.TestCase):
    def admit(self, prs, branch, key, base="main"):
        return pr_wip.admit(prs, pr_wip.producer_of(branch), POLICY, capacity=HEALTHY, linear_key=key,
                            branch=branch, base=base, linear_checked=True)

    def test_second_open_pr_on_a_key_is_refused_and_names_the_holder(self):
        prs = [open_pr(10, "codex/jov-7-a"), open_pr(11, "codex/other")]
        decision = self.admit(prs, "glm/jov-7-again", "JOV-7")
        self.assertFalse(decision["allowed"])
        self.assertEqual(decision["reason"], "linear-key-conflict")
        self.assertEqual(decision["landFirst"], [10])

    def test_free_key_admits(self):
        decision = self.admit([open_pr(10, "codex/jov-8-a")], "glm/jov-7-a", "JOV-7")
        self.assertTrue(decision["allowed"])

    def test_own_branch_and_stack_parents_are_not_conflicts(self):
        prs = [open_pr(10, "feat/jov-7-root"), open_pr(11, "feat/jov-7-mid", base="feat/jov-7-root")]
        self.assertTrue(self.admit(prs, "feat/jov-7-root", "JOV-7")["allowed"])
        self.assertTrue(self.admit(prs, "feat/jov-7-leaf", "JOV-7", base="feat/jov-7-mid")["allowed"])
        self.assertFalse(self.admit(prs, "feat/jov-7-sibling", "JOV-7")["allowed"])

    def test_missing_key_is_refused_unless_the_producer_is_exempt(self):
        refused = self.admit([], "codex/no-issue", None)
        self.assertEqual((refused["allowed"], refused["reason"]), (False, "linear-key-required"))
        self.assertTrue(self.admit([], "automation/skill-packs-1", None)["allowed"])

    def test_unreadable_inventory_defers_a_keyed_admission(self):
        decision = self.admit(None, "codex/jov-7-a", "JOV-7")
        self.assertEqual((decision["allowed"], decision["reason"]), (False, "linear-key-unverified"))

    def test_callers_that_do_not_pass_a_key_keep_the_old_admission(self):
        decision = pr_wip.admit([], "codex", POLICY, capacity=HEALTHY)
        self.assertTrue(decision["allowed"])

    def test_capacity_refusal_still_wins(self):
        closed = {**HEALTHY, "allowed": False, "reason": "github-quota"}
        decision = pr_wip.admit([], "codex", POLICY, capacity=closed, linear_key=None, linear_checked=True)
        self.assertEqual(decision["reason"], "github-quota")

    def test_cli_exit_codes(self):
        prs = [open_pr(10, "codex/jov-7-a")]
        with patch.object(pr_wip, "load_policy", return_value=POLICY), \
             patch.object(pr_wip, "observe_capacity", return_value=HEALTHY), \
             patch.object(pr_wip, "fetch_open_prs", return_value=prs), \
             patch("sys.stdout"):
            self.assertEqual(pr_wip.main(["admit", "--branch", "glm/jov-7-b", "--linear-key", "JOV-7"]), 3)
            self.assertEqual(pr_wip.main(["admit", "--branch", "glm/x", "--linear-key", ""]), 3)
            self.assertEqual(pr_wip.main(["admit", "--branch", "glm/jov-9-b", "--linear-key", "jov-9"]), 0)


class Shell:
    def __init__(self, comments=None, code=0):
        self.comments, self.code, self.calls = comments or [], code, []

    def __call__(self, args, timeout=30, **_):
        self.calls.append(args)
        if args[:3] == ["gh", "api", "--paginate"]:
            return SimpleNamespace(returncode=self.code, stdout="\n".join(self.comments), stderr="")
        return SimpleNamespace(returncode=0, stdout="", stderr="")


class RepairBudget(unittest.TestCase):
    def test_counts_only_fix_claims_on_the_exact_head_across_hosts(self):
        shell = Shell([claim(HEAD, host="gem"), claim(HEAD, host="air"), claim(HEAD, kind="gate"), claim("b" * 40)])
        self.assertEqual(pr_events.head_repair_claims(5, HEAD, shell), 2)
        self.assertIsNone(pr_events.repair_budget_reason(5, HEAD, shell))

    def test_third_claim_spends_the_head(self):
        shell = Shell([claim(HEAD, host=host) for host in ("gem", "air", "mbp")])
        self.assertEqual(pr_events.repair_budget_reason(5, HEAD, shell), pr_events.REPAIR_BUDGET_SPENT)

    def test_local_head_claims_spend_without_a_read_and_refunds_do_not_return_it(self):
        shell = Shell()
        record = {"sha": HEAD, "count": 0, "headClaims": 3}
        self.assertEqual(pr_events.repair_budget_reason(5, HEAD, shell, record=record), pr_events.REPAIR_BUDGET_SPENT)
        self.assertEqual(shell.calls, [])

    def test_new_head_opens_a_new_budget(self):
        record = {"sha": "b" * 40, "headClaims": 9, "budgetSpentHead": "b" * 40}
        self.assertIsNone(pr_events.repair_budget_reason(5, HEAD, Shell(), record=record))

    def test_unreadable_claims_refuse_without_escalating(self):
        self.assertEqual(pr_events.repair_budget_reason(5, HEAD, Shell(code=1)), "repair-budget-unreadable")


class Escalation(unittest.TestCase):
    def test_spent_budget_surfaces_once_with_the_failure_class(self):
        with tempfile.TemporaryDirectory() as tmp:
            host = SimpleNamespace(state=Path(tmp))
            shell = Shell([claim(HEAD, host=host_) for host_ in ("gem", "air", "mbp")])
            pr = {"number": 5, "headRefOid": HEAD, "headRefName": "codex/jov-1-x", "labels": [],
                  "mergeStateStatus": "BLOCKED", "statusCheckRollup": []}
            with patch.object(runner, "sh", shell), \
                 patch.object(runner.remediation, "classify_blocker", return_value={"cls": "fixable-by-model"}), \
                 patch.object(runner.pr_events, "add_label", return_value=True) as label:
                self.assertTrue(runner.repair_budget_refused(host, pr, {}))
                record = json.loads((Path(tmp) / "fix-attempts.json").read_text())["5"]
                self.assertTrue(runner.repair_budget_refused(host, pr, record))
            comments = [call for call in shell.calls if call[:3] == ["gh", "pr", "comment"]]
            self.assertEqual(len(comments), 1)
            self.assertIn("fixable-by-model", comments[0][-1])
            label.assert_called_once()
            self.assertEqual((record["escalated"], record["budgetSpentHead"], record["budgetClass"]),
                             (True, HEAD, "fixable-by-model"))

    def test_open_budget_claims_normally(self):
        with tempfile.TemporaryDirectory() as tmp:
            host = SimpleNamespace(state=Path(tmp))
            with patch.object(runner, "sh", Shell([claim(HEAD)])):
                self.assertFalse(runner.repair_budget_refused(host, {"number": 5, "headRefOid": HEAD}, {}))
            self.assertFalse((Path(tmp) / "fix-attempts.json").exists())


def node(number, branch, *, head=HEAD, base="main", comments=(), title=""):
    return {"number": number, "headRefName": branch, "baseRefName": base, "headRefOid": head, "title": title,
            "body": "", "createdAt": "2026-12-01T00:00:00Z", "comments": {"nodes": [{"body": c} for c in comments]}}


class Ratchet(unittest.TestCase):
    def test_census_counts_duplicates_beyond_the_first_and_skips_stacks(self):
        prs = [node(1, "a/jov-1-x"), node(2, "b/jov-1-y"), node(3, "c/jov-1-z"),
               node(4, "a/jov-2-root"), node(5, "a/jov-2-child", base="a/jov-2-root")]
        live = claim_ratchet.census(prs)
        self.assertEqual(live["duplicateLinearKeys"], 2)
        self.assertEqual(live["duplicates"], {"JOV-1": [1, 2, 3]})

    def test_census_counts_heads_over_budget_on_the_current_head_only(self):
        prs = [node(1, "x", comments=[claim(HEAD)] * 4), node(2, "y", comments=[claim(HEAD)] * 3),
               node(3, "z", comments=[claim("b" * 40)] * 9)]
        live = claim_ratchet.census(prs)
        self.assertEqual(live["headsOverRepairBudget"], 1)
        self.assertEqual(live["overBudget"], [{"pr": 1, "head": HEAD, "claims": 4}])

    def test_regressions_and_paydown_only_move_down(self):
        baseline = {"schema": claim_ratchet.SCHEMA, "duplicateLinearKeys": 1, "headsOverRepairBudget": 4}
        live = {"duplicateLinearKeys": 2, "headsOverRepairBudget": 0}
        self.assertEqual(claim_ratchet.regressions(live, baseline), ["duplicateLinearKeys 2 > baseline 1"])
        lowered = claim_ratchet.paydown(live, baseline)
        self.assertEqual((lowered["duplicateLinearKeys"], lowered["headsOverRepairBudget"]), (1, 0))

    def test_committed_baseline_is_valid(self):
        claim_ratchet.load_baseline()

    def test_observe_caches_for_an_hour_and_judge_alerts_on_regression(self):
        with tempfile.TemporaryDirectory() as tmp:
            calls = []

            def fetch():
                calls.append(1)
                return [node(1, "a/jov-1-x"), node(2, "b/jov-1-y"), node(3, "c/jov-1-z")]
            baseline = {"schema": claim_ratchet.SCHEMA, "duplicateLinearKeys": 1, "headsOverRepairBudget": 0}
            with patch.object(claim_ratchet, "load_baseline", return_value=baseline):
                obs = claim_ratchet.observe(Path(tmp), 1000.0, fetch=fetch)
                claim_ratchet.observe(Path(tmp), 1000.0 + 60, fetch=fetch)
            self.assertEqual(len(calls), 1)
            alerts = claim_ratchet.judge(obs)
            self.assertIn("claim-ratchet", alerts)
            self.assertIn("duplicateLinearKeys 2 > baseline 1", alerts["claim-ratchet"])
            self.assertEqual(claim_ratchet.observe(Path(tmp), 5000.0, fetch_remote=False)["claimRatchet"]["at"], 1000.0)


if __name__ == "__main__":
    unittest.main()
