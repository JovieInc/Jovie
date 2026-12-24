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
import linear_claim  # noqa: E402
import pr_wip  # noqa: E402
import repair_budget as rb  # noqa: E402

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
        self.assertEqual(linear_claim.linear_key_of(open_pr(1, "x", body="<!-- linear-claim-key: JOV-9 -->")), "JOV-9")
        self.assertEqual(linear_claim.linear_key_of(open_pr(1, "capy/jov-17473-claims", title="JOV-1")), "JOV-17473")
        self.assertEqual(linear_claim.linear_key_of(open_pr(1, "codex/fix", title="fix: thing (JOV-42)")), "JOV-42")
        self.assertIsNone(linear_claim.linear_key_of(open_pr(1, "codex/fix", title="fix", body="Related to JOV-5")))
        self.assertIsNone(linear_claim.linear_key_of(open_pr(1, "codex/utf-8", title="handle UTF-8 names")))


class LinearAdmission(unittest.TestCase):
    def admit(self, prs, branch, key, base="main"):
        return pr_wip.admit([], pr_wip.producer_of(branch), POLICY, capacity=HEALTHY,
                            linear={"key": key, "branch": branch, "base": base, "prs": prs})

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
        decision = pr_wip.admit([], "codex", POLICY, capacity=closed, linear={"key": None})
        self.assertEqual(decision["reason"], "github-quota")

    def test_cli_exit_codes(self):
        prs = [open_pr(10, "codex/jov-7-a")]
        with patch.object(pr_wip, "load_policy", return_value=POLICY), \
             patch.object(pr_wip, "observe_capacity", return_value=HEALTHY), \
             patch.object(pr_wip, "fetch_open_prs", return_value=[]), \
             patch.object(linear_claim, "holder_inventory", side_effect=lambda key: prs), \
             patch("sys.stdout"):
            self.assertEqual(pr_wip.main(["admit", "--branch", "glm/jov-7-b", "--linear-key", "JOV-7"]), 3)
            self.assertEqual(pr_wip.main(["admit", "--branch", "glm/x", "--linear-key", ""]), 3)
            self.assertEqual(pr_wip.main(["admit", "--branch", "glm/jov-9-b", "--linear-key", "jov-9"]), 0)


class HolderInventory(unittest.TestCase):
    def test_merges_search_bodies_into_the_light_inventory_and_fails_closed(self):
        light = "\n".join(json.dumps(row) for row in (open_pr(10, "codex/x"), open_pr(11, "codex/y")))
        replies = {"graphql": {"code": 0, "stdout": light}, "search/issues": {
            "code": 0, "stdout": json.dumps({"number": 11, "body": "<!-- linear-claim-key: JOV-7 -->"})}}

        def run_gh(args, priority=None):
            return next(reply for name, reply in replies.items() if name in args)
        rows = linear_claim.holder_inventory("JOV-7", run_gh)
        self.assertEqual(linear_claim.holders(rows, "JOV-7", "glm/other"), [11])
        replies["search/issues"] = {"code": 75, "stdout": ""}
        self.assertIsNone(linear_claim.holder_inventory("JOV-7", run_gh))


class HolderInventoryRestFallback(unittest.TestCase):
    """GraphQL refused (some cloud sessions): the REST pull list stands in, and still fails closed."""

    @staticmethod
    def rest_row(number, branch, *, body="", base="main"):
        return json.dumps({"number": number, "title": "", "headRefName": branch, "baseRefName": base,
                           "createdAt": "2026-12-01T00:00:00Z", "body": body})

    def fake(self, pages, *, search_code=0):
        calls = []

        def run_gh(args, priority=None):
            calls.append(args)
            if "graphql" in args:
                return {"code": 1, "stdout": "", "stderr": "GraphQL is refused"}
            if "search/issues" in args:
                return {"code": search_code, "stdout": ""}
            page = int(next(arg for arg in args if arg.startswith("page=")).split("=", 1)[1])
            reply = pages[page - 1] if page <= len(pages) else []
            if reply is None:
                return {"code": 1, "stdout": ""}
            return {"code": 0, "stdout": "\n".join(reply)}
        return run_gh, calls

    def test_rest_list_finds_a_holder_by_claim_marker_when_graphql_is_refused(self):
        run_gh, _ = self.fake([[self.rest_row(10, "codex/x"),
                                self.rest_row(11, "codex/y", body="<!-- linear-claim-key: JOV-7 -->")]])
        rows = linear_claim.holder_inventory("JOV-7", run_gh)
        self.assertEqual(linear_claim.holders(rows, "JOV-7", "glm/other"), [11])

    def test_rest_list_reads_every_page_until_a_short_one(self):
        first = [self.rest_row(n, f"codex/b{n}") for n in range(1, linear_claim.REST_PAGE_SIZE + 1)]
        run_gh, calls = self.fake([first, [self.rest_row(500, "glm/jov-7-a")]])
        rows = linear_claim.holder_inventory("JOV-7", run_gh)
        self.assertEqual(len(rows), linear_claim.REST_PAGE_SIZE + 1)
        self.assertEqual(linear_claim.holders(rows, "JOV-7", "glm/other"), [500])
        self.assertEqual(sum("state=open" in args for args in calls), 2)

    def test_refuses_when_neither_graphql_nor_rest_can_be_read(self):
        run_gh, _ = self.fake([None])
        self.assertIsNone(linear_claim.holder_inventory("JOV-7", run_gh))

    def test_refuses_when_a_later_rest_page_fails(self):
        first = [self.rest_row(n, f"codex/b{n}") for n in range(1, linear_claim.REST_PAGE_SIZE + 1)]
        run_gh, _ = self.fake([first, None])
        self.assertIsNone(linear_claim.holder_inventory("JOV-7", run_gh))

    def test_refuses_when_the_last_allowed_rest_page_is_full(self):
        full = [self.rest_row(n, f"codex/b{n}") for n in range(1, linear_claim.REST_PAGE_SIZE + 1)]
        run_gh, calls = self.fake([full] * linear_claim.REST_MAX_PAGES)
        self.assertIsNone(linear_claim.holder_inventory("JOV-7", run_gh))
        self.assertEqual(sum("state=open" in args for args in calls), linear_claim.REST_MAX_PAGES)

    def test_refuses_when_the_search_fails_even_with_rest(self):
        run_gh, _ = self.fake([[self.rest_row(10, "codex/x")]], search_code=75)
        self.assertIsNone(linear_claim.holder_inventory("JOV-7", run_gh))

    def test_admit_refuses_retryably_when_no_route_reads(self):
        run_gh, _ = self.fake([None])
        linear = linear_claim.context("JOV-7", "glm/jov-7-b", "main",
                                      read=lambda key: linear_claim.holder_inventory(key, run_gh))
        decision = pr_wip.admit([], "glm", POLICY, capacity=HEALTHY, linear=linear)
        self.assertEqual((decision["allowed"], decision["reason"]), (False, "linear-key-unverified"))


class AdmissionFailsClosed(unittest.TestCase):
    """pr-admission.tla.ts MODE pr-open: no gate decision fails open; races settle on the lowest PR."""
    def test_marketing_claim_key_with_an_unknown_inventory_refuses_retryably(self):
        """Probe pr-open-unknown-admits: prs=None (exempt producer, timed-out read) admitted on the key."""
        decision = pr_wip.admit(None, "codex", POLICY, capacity=HEALTHY, claim_key="marketing:home:hero",
                                marketing_surface=True)
        self.assertEqual((decision["allowed"], decision["reason"]), (False, "claim-key-unverified"))

    def test_an_empty_repo_is_a_known_empty_inventory(self):
        self.assertEqual(pr_wip.safe_inventory(lambda: []), [])
        self.assertIsNone(pr_wip.safe_inventory(lambda: None))

    def test_exempt_producers_still_read_the_claim_key_holders(self):
        lck = __import__("lane_claim_key")
        held = [open_pr(40, "codex/hero", body=lck.marker_for_key("marketing:home:hero"))]
        with patch.object(pr_wip, "load_policy", return_value=POLICY), \
             patch.object(pr_wip, "observe_capacity", return_value=HEALTHY), \
             patch.object(pr_wip, "fetch_open_prs", side_effect=AssertionError("exempt: no WIP census")), \
             patch.object(linear_claim, "holder_inventory", side_effect=lambda key: held) as read, \
             patch("sys.stdout"):
            code = pr_wip.main(["admit", "--branch", "tim/hero", "--claim-key", "marketing:home:hero",
                                "--marketing-surface"])
        self.assertNotEqual(code, 0)
        read.assert_called_once_with("marketing:home:hero")

    def test_recent_bodies_cover_a_lagging_search_index(self):
        """Probe pr-open-search-lag: a PR whose key is only in its body marker was invisible
        until the search index caught up, so a second PR on the key was admitted."""
        light = "\n".join(json.dumps(row) for row in (open_pr(10, "codex/x"), open_pr(11, "codex/y")))

        def run_gh(args, priority=None):
            query = next((arg for arg in args if str(arg).startswith("query=")), "")
            if "search/issues" in args:
                return {"code": 0, "stdout": ""}  # the index has not seen #11 yet
            if "CREATED_AT" in query:
                return {"code": 0, "stdout": json.dumps({"number": 11, "body": "<!-- linear-claim-key: JOV-7 -->"})}
            return {"code": 0, "stdout": light}
        rows = linear_claim.holder_inventory("JOV-7", run_gh)
        self.assertEqual(linear_claim.holders(rows, "JOV-7", "glm/other"), [11])

    def test_after_create_the_later_pr_on_a_key_is_the_duplicate(self):
        """Probe pr-open-no-recheck: two pr-opens read no holder, then both created."""
        prs = [open_pr(10, "codex/jov-7-a"), open_pr(12, "glm/jov-7-b"), open_pr(11, "feat/jov-7-child", base="glm/jov-7-b")]
        self.assertEqual(linear_claim.duplicate_of(prs, "JOV-7", 12, "glm/jov-7-b"), 10)
        self.assertIsNone(linear_claim.duplicate_of(prs, "JOV-7", 10, "codex/jov-7-a"))
        self.assertIsNone(linear_claim.duplicate_of([open_pr(12, "glm/jov-7-b")], "JOV-7", 12, "glm/jov-7-b"))

    def test_recheck_cli_closes_only_the_later_pr_and_defers_when_unreadable(self):
        prs = [open_pr(10, "codex/jov-7-a"), open_pr(12, "glm/jov-7-b")]
        for inventory, branch, number, code in ((prs, "glm/jov-7-b", 12, 3), (prs, "codex/jov-7-a", 10, 0),
                                                (None, "glm/jov-7-b", 12, 75)):
            with self.subTest(number=number, readable=inventory is not None), \
                 patch.object(linear_claim, "holder_inventory", side_effect=lambda key, rows=inventory: rows), \
                 patch("sys.stdout"):
                self.assertEqual(pr_wip.main(["recheck", "--pr", str(number), "--branch", branch,
                                              "--linear-key", "JOV-7"]), code)

    def test_recheck_cli_covers_the_marketing_claim_key(self):
        lck = __import__("lane_claim_key")
        marker = lck.marker_for_key("marketing:home:hero")
        prs = [open_pr(10, "codex/hero-a", body=marker), open_pr(12, "codex/hero-b", body=marker)]
        with patch.object(linear_claim, "holder_inventory", side_effect=lambda key: prs), patch("sys.stdout"):
            self.assertEqual(pr_wip.main(["recheck", "--pr", "12", "--branch", "codex/hero-b",
                                          "--claim-key", "marketing:home:hero", "--marketing-surface"]), 3)
            self.assertEqual(pr_wip.main(["recheck", "--pr", "10", "--branch", "codex/hero-a",
                                          "--claim-key", "marketing:home:hero", "--marketing-surface"]), 0)


class Gh:
    """Canned budgeted gh: argument lists without the binary, dict results."""
    def __init__(self, comments=None, code=0):
        self.comments, self.code, self.calls = comments or [], code, []

    def __call__(self, args):
        self.calls.append(list(args))
        if args[:2] == ["api", "--paginate"]:
            return {"code": self.code, "stdout": "\n".join(self.comments), "stderr": ""}
        return {"code": 0, "stdout": "", "stderr": ""}


class RepairBudget(unittest.TestCase):
    def test_counts_only_fix_claims_on_the_exact_head_across_hosts(self):
        gh = Gh([claim(HEAD, host="gem"), claim(HEAD, host="air"), claim(HEAD, kind="gate"), claim("b" * 40)])
        self.assertEqual(rb.head_repair_claims(5, HEAD, gh), 2)
        self.assertIsNone(rb.repair_budget_reason(5, HEAD, gh))

    def test_third_claim_spends_the_head(self):
        gh = Gh([claim(HEAD, host=host) for host in ("gem", "air", "mbp")])
        self.assertEqual(rb.repair_budget_reason(5, HEAD, gh), rb.REPAIR_BUDGET_SPENT)

    def test_local_head_claims_spend_without_a_read_and_refunds_do_not_return_it(self):
        gh = Gh()
        record = {"sha": HEAD, "count": 0, "headClaims": 3}
        self.assertEqual(rb.repair_budget_reason(5, HEAD, gh, record), rb.REPAIR_BUDGET_SPENT)
        self.assertEqual(gh.calls, [])

    def test_new_head_opens_a_new_budget(self):
        record = {"sha": "b" * 40, "headClaims": 9, "budgetSpentHead": "b" * 40}
        self.assertIsNone(rb.repair_budget_reason(5, HEAD, Gh(), record))

    def test_unreadable_claims_refuse_without_escalating(self):
        self.assertEqual(rb.repair_budget_reason(5, HEAD, Gh(code=1)), "repair-budget-unreadable")


class Escalation(unittest.TestCase):
    def claim_with(self, tmp, comments, code=0):
        gh, labels = Gh(comments, code), []
        with patch.object(rb, "budgeted", return_value=gh), \
             patch("remediation.classify_blocker", return_value={"cls": "fixable-by-model"}):
            refused = rb.refuse_claim(5, HEAD, None, Path(tmp), labels.append)
        return refused, gh, labels

    def test_spent_budget_refuses_and_surfaces_once_with_the_failure_class(self):
        with tempfile.TemporaryDirectory() as tmp:
            spent = [claim(HEAD, host=host) for host in ("gem", "air", "mbp")]
            first, gh, labels = self.claim_with(tmp, spent)
            again, gh_again, labels_again = self.claim_with(tmp, spent)
            record = json.loads((Path(tmp) / "fix-attempts.json").read_text())["5"]
        self.assertTrue(first and again)
        comments = [call for call in gh.calls + gh_again.calls if call[:2] == ["pr", "comment"]]
        self.assertEqual(len(comments), 1)
        self.assertIn("fixable-by-model", comments[0][-1])
        self.assertEqual((labels, labels_again), ([5], []))
        self.assertEqual((record["escalated"], record["budgetSpentHead"], record["budgetClass"]),
                         (True, HEAD, "fixable-by-model"))

    def test_open_budget_claims_normally(self):
        with tempfile.TemporaryDirectory() as tmp:
            refused, _, labels = self.claim_with(tmp, [claim(HEAD)])
            self.assertFalse(refused)
            self.assertEqual(labels, [])
            self.assertFalse((Path(tmp) / "fix-attempts.json").exists())

    def test_unreadable_budget_refuses_without_escalating(self):
        """pr-admission.tla.ts probe fix-claim-unreadable-count-admits: an unreadable count was
        read as 0 and admitted, so a head could collect claims past its budget."""
        with tempfile.TemporaryDirectory() as tmp:
            refused, gh, labels = self.claim_with(tmp, [], code=1)
            self.assertTrue(refused)
            self.assertEqual(labels, [])
            self.assertFalse([call for call in gh.calls if call[:2] == ["pr", "comment"]])
            self.assertFalse((Path(tmp) / "fix-attempts.json").exists())

    def test_post_claim_posts_nothing_when_the_budget_is_spent(self):
        with patch.object(runner.repair_budget, "refuse_claim", return_value=True), \
             patch.object(runner, "sh") as sh:
            self.assertIs(runner.post_claim(5, HEAD, "fix"), False)
        sh.assert_not_called()

    def test_post_claim_budgeted_read_goes_through_the_lane_runner(self):
        calls = []

        def sh(args, timeout=600, **_):
            calls.append(args)
            return SimpleNamespace(returncode=0, stdout="", stderr="")
        with tempfile.TemporaryDirectory() as tmp, patch.dict("os.environ", {"JOVIE_API_STATE": "memory"}), \
             patch.object(runner, "sh", sh), patch.object(runner, "lane_state_dir", return_value=Path(tmp)):
            runner.post_claim(5, HEAD, "fix")
        self.assertTrue(any("comments?per_page=100" in " ".join(call) for call in calls))
        self.assertTrue(any(call[1:3] == ["pr", "comment"] for call in calls))


class ClaimRace:
    """Fake gh for post_claim: the PR's claim comments, posted, listed and deleted by id."""
    def __init__(self, rows=(), *, post=0, read=0):
        self.rows = [{"id": i + 1, "body": body} for i, body in enumerate(rows)]
        self.post, self.read, self.calls = post, read, []

    def __call__(self, args, timeout=600, **_):
        self.calls.append(list(args))
        if args[1:3] == ["pr", "comment"]:
            if self.post == 0:
                self.rows.append({"id": len(self.rows) + 100, "body": args[args.index("--body") + 1]})
            return SimpleNamespace(returncode=self.post, stdout="", stderr="")
        if "DELETE" in args:
            ident = int(args[-1].rsplit("/", 1)[1])
            self.rows = [row for row in self.rows if row["id"] != ident]
            return SimpleNamespace(returncode=0, stdout="", stderr="")
        if args[:3] == ["gh", "api", "--paginate"] and "comments" in args[3]:
            out = "\n".join(json.dumps(row) for row in self.rows if row["body"].startswith("🤖 lane claim "))
            return SimpleNamespace(returncode=self.read, stdout="" if self.read else out, stderr="")
        return SimpleNamespace(returncode=0, stdout="", stderr="")


CLAIM_NOW = 1_800_000_000.0  # the test clock; claim_standing reads pr_events.time.time()


def live_claim(sha=HEAD, kind="fix", host="air", age=60):
    from datetime import datetime, timezone
    at = datetime.fromtimestamp(CLAIM_NOW - age, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return f"🤖 lane claim kind={kind} sha={sha} host={host} at={at}"


class PostClaimRace(unittest.TestCase):
    """pr-admission.tla.ts MODE fix-claim: post, re-read, and keep only the earliest live claim."""
    def post(self, gh, kind="fix"):
        def delete(args, **_):
            gh(["gh", *args])
            return {"code": 0, "stdout": "", "stderr": "", "deferred": False}
        with patch.object(runner.repair_budget, "refuse_claim", return_value=False), \
             patch.object(runner, "sh", gh), patch.object(runner, "red_dispatch_stamps", return_value=None), \
             patch("apiclient.gh.run_gh", delete), patch.object(runner.pr_events.time, "time", return_value=CLAIM_NOW):
            return runner.post_claim(5, HEAD, kind)

    def test_the_only_claim_holds(self):
        gh = ClaimRace()
        self.assertIs(self.post(gh), True)
        self.assertEqual(len(gh.rows), 1)

    def test_a_failed_post_is_not_a_claim(self):
        """Probe fix-claim-failed-post-claims: the post's exit status was ignored."""
        self.assertIs(self.post(ClaimRace(post=1)), False)

    def test_two_hosts_that_both_saw_no_claim_keep_only_the_earliest(self):
        """Probe fix-claim-no-reread: both hosts read no claim and both posted and fixed."""
        gh = ClaimRace([live_claim(host="air")])
        self.assertIs(self.post(gh), False)
        self.assertEqual([row["body"] for row in gh.rows], [live_claim(host="air")], "the loser deletes its claim")

    def test_an_expired_or_other_head_claim_does_not_win(self):
        gh = ClaimRace([live_claim(host="air", age=runner.pr_events.CLAIM_TTL_S + 60), live_claim(sha="b" * 40)])
        self.assertIs(self.post(gh), True)

    def test_an_unreadable_reread_yields(self):
        gh = ClaimRace(read=1)
        self.assertIs(self.post(gh), False)
        self.assertEqual(len(gh.rows), 1, "an unverified claim stays posted: it can only block, never double")

    def test_claims_past_the_head_budget_yield_even_when_the_count_raced(self):
        """Probe fix-claim-cap-race: the count was read before posting, so racing hosts overran it."""
        old = [live_claim(host=h, age=runner.pr_events.CLAIM_TTL_S + 60) for h in ("gem", "mbp", "air")]
        self.assertIs(self.post(ClaimRace(old)), False)

    def test_a_gate_claim_yields_to_an_earlier_live_fix_claim(self):
        self.assertIs(self.post(ClaimRace([live_claim(kind="fix")]), kind="gate"), False)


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
