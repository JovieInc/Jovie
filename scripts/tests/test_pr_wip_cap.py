"""Per-agent WIP cap: finish before starting (Tim 2026-11-22, "Do all three").

An agent at its cap takes no new issue and pr:open refuses a new PR, naming the PRs to land,
repair or hand off first. claude/ branches are capped per session. Split from test_pr_wip.py
(size budget). Run with:
    python3 -m unittest scripts.tests.test_pr_wip_cap -v
"""
from __future__ import annotations

import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_pr_wip import HEALTHY, NOW, POLICY, iso, pr, pr_wip  # noqa: E402  (helpers only, no TestCase)


class CloudRunnerAdmission(unittest.TestCase):
    def setUp(self):
        from apiclient.policy import empty_credential
        from apiclient.store import MemoryLedgerStore

        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        store = MemoryLedgerStore()
        state = empty_credential(int(NOW * 1000))
        state["buckets"] = {key: {"remaining": 4000, "limit": 5000, "resetAt": (NOW + 3600) * 1000,
                                  "observedAt": NOW * 1000} for key in ("core", "graphql")}
        store.transact("github", lambda ledger: ledger["credentials"].update({"fixture": state}))
        self.enterContext(patch("apiclient.store.default_store", return_value=store))
        self.enterContext(patch("apiclient.store.default_state_root", return_value=self.root))
        self.enterContext(patch("apiclient.gh.gh_credential", return_value="fixture"))
        self.enterContext(patch("pr_wip.time.time", return_value=NOW))
        self.enterContext(patch.object(pr_wip, "fetch_open_prs", return_value=[]))
        self.gh = self.enterContext(patch("apiclient.run_gh"))

    def admit(self, queued=0, age=0, running=1, bad=None):
        def reply(args, **options):
            self.assertEqual((options["max_attempts"], options["max_wait_ms"]), (1, 0))
            self.assertEqual(args[0], "api")
            url = args[1]
            self.assertIn("repos/JovieInc/Jovie/actions/runs?", url)
            self.assertIn("per_page=1", url)
            busy = "status=in_progress" in url
            if busy and bad is not None:
                return bad
            if not busy:
                self.assertIn("status=queued", url)
                self.assertIn("created=%3E%3D" + iso(NOW - 7200), url)
            count = running if busy else queued
            wait = age if queued == 1 or f"&page={queued}&" in url else 0
            row = {"status": "in_progress" if busy else "queued", "created_at": iso(NOW - wait)}
            return {"code": 0, "stdout": json.dumps({"total_count": count, "workflow_runs": [row] if count else []})}

        self.gh.side_effect = reply
        with patch("sys.stdout", new_callable=io.StringIO) as output:
            code = pr_wip.main(["admit", "--branch", "codex/new", "--session", ""])
        return code, json.loads(output.getvalue())

    def test_missing_file_brakes_on_depth_or_oldest_wait(self):
        for count, age in ((400, 0), (2, 900)):
            with self.subTest(count=count):
                code, decision = self.admit(count, age)
                self.assertEqual((code, decision["reason"]), (75, "ci-runner-backlog"))
                self.assertTrue(decision["ci"]["known"])

    def test_depth_alone_needs_no_tail_beyond_github_search_limit(self):
        code, decision = self.admit(1500)
        self.assertEqual((code, decision["reason"]), (75, "ci-runner-backlog"))
        self.assertIsNone(decision["ci"]["oldestMin"])
        self.assertEqual(self.gh.call_count, 2)

    def test_running_does_not_count_as_queued(self):
        for count in (0, 399):
            code, decision = self.admit(count, 840, running=500)
            self.assertEqual((code, decision["reason"]), (0, "within-capacity"))
            self.assertEqual(decision["ci"]["queuedRuns"], count)
            self.assertEqual(decision["ci"]["runningRuns"], 500)

    def test_unreadable_or_partial_result_is_unknown_even_with_a_deep_queue(self):
        for bad in ({"code": 0, "stdout": '{"incomplete_results":true,"total_count":0,"workflow_runs":[]}'},
                    {"code": 75}, {"code": 0, "stdout": "broken"},
                    {"code": 0, "stdout": '{"total_count":1,"workflow_runs":[]}'}):
            code, decision = self.admit(400, bad=bad)
            self.assertEqual((code, decision["reason"]), (0, "capacity-unknown"))
            self.assertFalse(decision["ci"]["known"])
            self.assertIn("ci", decision["unknown"])

    def test_timeout_does_not_retry_or_report_free(self):
        with patch("runner_backlog.default_run", side_effect=TimeoutError) as run:
            self.gh.side_effect = lambda args, **options: options["run"](args, {})
            decision = pr_wip.observe_capacity(new_pr=True)
        self.assertEqual(decision["reason"], "capacity-unknown")
        run.assert_called_once()
        self.assertTrue(0 < run.call_args.kwargs["timeout"] <= 3)

    def test_existing_file_and_background_observation_do_not_probe(self):
        self.assertIn("ci", pr_wip.observe_capacity(refresh=True)["unknown"])
        (self.root / "release-flow.json").write_text(json.dumps({
            "schema": "symphony-release-flow/v1", "observedAt": NOW, "queuedRuns": 0}))
        self.assertEqual(self.admit(400)[1]["reason"], "within-capacity")
        self.gh.assert_not_called()


class WipCapAdmission(unittest.TestCase):
    def test_marketing_surface_admits_despite_full_codex_cap_without_claim_conflict(self):
        import lane_claim_key as lck

        key = "marketing:home:composition"
        prs = [pr(n, f"codex/jov-{n}") for n in range(12)]
        out = pr_wip.admit(
            prs, "codex", {**POLICY, "caps": {"codex": 8}}, capacity=HEALTHY,
            claim_key=key, marketing_surface=True,
        )
        self.assertEqual((out["allowed"], out["reason"], out["wipScope"]), (True, "claim-key-admit", "claim-key"))

    def test_marketing_surface_refuses_same_claim_key_conflict(self):
        import lane_claim_key as lck

        key = "marketing:route:pay"
        marker = lck.marker_for_key(key)
        prs = [pr(n, f"codex/jov-{n}") for n in range(12)]
        prs.append(pr(50, "codex/marketing-pay", body=marker))
        out = pr_wip.admit(
            prs, "codex", {**POLICY, "caps": {"codex": 8}}, capacity=HEALTHY,
            claim_key=key, marketing_surface=True,
        )
        self.assertEqual((out["allowed"], out["reason"]), (False, "claim-key-conflict"))
        self.assertIn(50, out["landFirst"])

    def test_twelve_prs_against_eight_refuse_new_work_and_name_the_prs_to_land(self):
        """Tim 2026-11-22: finish before starting. A full producer gets wip-cap, oldest PRs first."""
        prs = [pr(n, f"codex/jov-{n}", draft=n < 10, state="DIRTY" if n < 6 else "BLOCKED") for n in range(12)]
        policy = {**POLICY, "caps": {"codex": 8}}
        out = pr_wip.admit(prs, "codex", policy, capacity=HEALTHY)
        self.assertEqual((out["allowed"], out["used"], out["cap"], out["reason"]), (False, 12, 8, "wip-cap"))
        self.assertEqual(len(out["landFirst"]), 10)
        self.assertIn("land", out["nextAction"])
        self.assertEqual(out["reservation"], "at-request", "a prospective check does not invent an entire PR's quota cost")

    def test_one_below_the_cap_admits(self):
        prs = [pr(n, f"codex/jov-{n}") for n in range(7)]
        out = pr_wip.admit(prs, "codex", {**POLICY, "caps": {"codex": 8}}, capacity=HEALTHY)
        self.assertEqual((out["allowed"], out["wipUsed"], out["reason"]), (True, 7, "within-capacity"))

    def test_capacity_exhaustion_wins_over_the_cap(self):
        exhausted = {"allowed": False, "known": True, "reason": "github-quota:core", "blockers": ["github-quota:core"]}
        prs = [pr(n, f"codex/jov-{n}") for n in range(12)]
        self.assertEqual(pr_wip.admit(prs, "codex", {**POLICY, "caps": {"codex": 8}}, capacity=exhausted)["reason"],
                         "github-quota:core")

    def test_unreadable_inventory_fails_open_but_says_so(self):
        out = pr_wip.admit(None, "codex", POLICY, capacity=HEALTHY)
        self.assertEqual((out["allowed"], out["wipKnown"]), (True, False))

    def test_shared_prefix_is_capped_per_session_not_across_sessions(self):
        policy = {**POLICY, "caps": {"claude": 60}, "perSession": ["claude"], "perSessionCap": 3}
        everyone = [pr(n, f"claude/thread-{n}") for n in range(40)]
        mine = [pr(n, f"claude/thread-{n}") for n in range(3)]
        full = pr_wip.admit(everyone, "claude", policy, capacity=HEALTHY, session_prs=mine)
        self.assertEqual((full["allowed"], full["reason"], full["wipScope"], full["wipCap"]), (False, "wip-cap", "session", 3))
        room = pr_wip.admit(everyone, "claude", policy, capacity=HEALTHY, session_prs=mine[:2])
        self.assertTrue(room["allowed"])
        no_session = pr_wip.admit(everyone, "claude", policy, capacity=HEALTHY)
        self.assertEqual((no_session["allowed"], no_session["wipScope"]), (True, "producer"))

    def test_handed_off_prs_do_not_count_toward_the_cap(self):
        prs = [pr(n, f"codex/jov-{n}", labels=["lane-fix-escalating"]) for n in range(12)]
        self.assertTrue(pr_wip.admit(prs, "codex", {**POLICY, "caps": {"codex": 8}}, capacity=HEALTHY)["allowed"])


class ThreadCaps(unittest.TestCase):
    """JOV-17878: capy/ is one prefix for every Capy thread, so each thread is counted on its own."""
    PARK = "<!-- jovie-auto-ready: park -->"
    RULE = {**POLICY, "threadCaps": {"capy": {"idPattern": "JOVI-[1-9][0-9]*", "perThread": 2, "unmarked": 3, "overall": 8}}}

    def capy(self, number, thread=None, **kwargs):
        body = kwargs.pop("body", "") + (f"<!-- agent-session: {thread} -->" if thread else "")
        return pr(number, f"capy/jov-{number}", body=body, **kwargs)

    def admit(self, prs, session=None):
        return pr_wip.admit(prs, "capy", self.RULE, capacity=HEALTHY, session=session)

    def test_threads_are_counted_separately_and_one_is_refused_at_its_own_cap(self):
        prs = [self.capy(1, "JOVI-61"), self.capy(2, "JOVI-61"), self.capy(3, "JOVI-616")]
        full = self.admit(prs, "JOVI-61")
        self.assertEqual((full["allowed"], full["reason"], full["wipScope"], full["wipUsed"], full["wipCap"], full["landFirst"]),
                         (False, "wip-cap", "thread", 2, 2, [1, 2]))
        room = self.admit(prs, "JOVI-616")
        self.assertEqual((room["allowed"], room["wipScope"], room["wipUsed"]), (True, "thread", 1))

    def test_the_overall_limit_refuses_a_thread_with_room_of_its_own(self):
        prs = [self.capy(n, f"JOVI-{100 + n}") for n in range(1, 9)]
        full = self.admit(prs, "JOVI-999")
        self.assertEqual((full["allowed"], full["wipScope"], full["wipUsed"], full["wipCap"]), (False, "producer", 8, 8))
        self.assertTrue(self.admit(prs[:7], "JOVI-999")["allowed"])

    def test_a_missing_or_invalid_thread_code_uses_the_shared_count(self):
        prs = [self.capy(1), self.capy(2, "session_abc123"),
               self.capy(3, "JOVI-7", body="<!-- agent-session: JOVI-8 -->"), self.capy(4, "JOVI-9")]
        for session in (None, "", "session_abc123", "JOV-17878", "JOVI-7 OR"):
            out = self.admit(prs, session)
            self.assertEqual((out["allowed"], out["wipScope"], out["wipUsed"], out["landFirst"]), (False, "unmarked", 3, [1, 2, 3]))
        self.assertTrue(self.admit(prs, "JOVI-7")["allowed"])
        self.assertTrue(self.admit(prs[1:])["allowed"])

    def test_deliberately_parked_drafts_count_only_toward_the_overall_limit(self):
        parked = [self.capy(n, "JOVI-61", draft=True, body=self.PARK) for n in range(1, 8)]
        self.assertEqual(self.admit(parked, "JOVI-61")["wipUsed"], 0)
        waiting = [self.capy(n, "JOVI-61", draft=True) for n in (20, 21)]
        self.assertFalse(self.admit(waiting, "JOVI-61")["allowed"], "a draft waiting on CI or a lane is still open work")
        self.assertEqual(self.admit(parked + waiting[:1], "JOVI-61")["wipScope"], "producer")

    def test_unreadable_inventory_is_reported_unknown(self):
        out = self.admit(None, "JOVI-61")
        self.assertEqual((out["allowed"], out["wipKnown"]), (True, False))

    def test_checked_in_policy_covers_capy_without_raising_the_repo_total(self):
        policy = pr_wip.load_policy()
        rule = policy["threadCaps"]["capy"]
        self.assertTrue(1 <= rule["perThread"] <= rule["unmarked"] < rule["overall"])
        self.assertEqual(pr_wip.cap_for("capy", policy), rule["overall"])
        self.assertEqual(pr_wip.total_cap(policy), pr_wip.total_cap({**policy, "threadCaps": {}}))

    def test_cli_passes_the_thread_code_and_makes_no_search_call(self):
        prs = [self.capy(1, "JOVI-61"), self.capy(2, "JOVI-61")]
        for session, code in (("JOVI-61", 3), ("JOVI-62", 0)):
            with patch.object(pr_wip, "observe_capacity", return_value=HEALTHY), \
                    patch.object(pr_wip, "load_policy", return_value=self.RULE), \
                    patch.object(pr_wip, "fetch_open_prs", return_value=prs), \
                    patch.object(pr_wip, "fetch_session_prs", side_effect=AssertionError("no search")), \
                    patch("sys.stdout", new_callable=io.StringIO):
                self.assertEqual(pr_wip.main(["admit", "--branch", "capy/new", "--session", session]), code)


class StacksCountOnce(unittest.TestCase):
    """JOV-17568: grouped work goes up as one stack, so the cap reads it as one piece of work."""
    SESSION = {**POLICY, "caps": {"claude": 60}, "perSession": ["claude"], "perSessionCap": 2}

    @staticmethod
    def chain(first, prefix="claude/a", size=4, root_labels=()):
        rows = [{**pr(first + n, f"{prefix}-{n}", labels=root_labels if n == 0 else ()),
                 "baseRefName": f"{prefix}-{n - 1}" if n else "main"} for n in range(size)]
        return rows

    def session(self, prs, mine, base="main"):
        found = [{"number": row["number"], "createdAt": row["createdAt"], "labels": row["labels"]} for row in mine]
        return pr_wip.admit(prs, "claude", self.SESSION, capacity=HEALTHY, session_prs=found, base=base)

    def test_a_four_layer_stack_uses_one_slot(self):
        stack = self.chain(1)
        out = self.session(stack, stack)
        self.assertEqual((out["allowed"], out["wipUsed"]), (True, 1))

    def test_a_full_session_adds_a_layer_but_no_new_work(self):
        stack, other = self.chain(1, size=2), {**pr(9, "claude/other"), "baseRefName": "main"}
        prs = [*stack, other]
        self.assertTrue(self.session(prs, prs, base="claude/a-1")["allowed"])
        self.assertEqual((self.session(prs, prs)["allowed"], self.session(prs, prs)["landFirst"]), (False, [1, 9]))

    def test_a_layer_on_someone_elses_or_a_held_root_counts_as_its_own_work(self):
        theirs = self.chain(1, size=3)
        self.assertEqual(self.session(theirs, theirs[1:])["wipUsed"], 2)
        self.assertFalse(self.session(theirs, theirs[1:], base="claude/a-2")["allowed"])
        held = self.chain(1, size=2, root_labels=["hold"])
        self.assertEqual(self.session(held, held)["wipUsed"], 1)

    def test_a_pr_on_a_branch_with_no_open_pr_still_counts(self):
        rows = [{**pr(n, f"claude/x-{n}"), "baseRefName": "release"} for n in (1, 2)]
        self.assertFalse(self.session(rows, rows)["allowed"])

    def test_an_unreadable_inventory_counts_every_layer(self):
        self.assertEqual(self.session(None, self.chain(1))["wipUsed"], 4)

    def test_producer_and_thread_limits_count_a_stack_once_too(self):
        codex = [row for n in range(3) for row in self.chain(10 * n + 1, f"codex/s{n}")]
        limited = lambda cap: pr_wip.admit(codex, "codex", {**POLICY, "caps": {"codex": cap}}, capacity=HEALTHY)
        self.assertEqual((limited(4)["allowed"], limited(4)["wipUsed"]), (True, 3))
        capy = [{**row, "body": "<!-- agent-session: JOVI-61 -->"} for row in self.chain(1, "capy/a")]
        thread = lambda rows, **kw: pr_wip.admit(rows, "capy", ThreadCaps.RULE, capacity=HEALTHY, session="JOVI-61", **kw)
        self.assertEqual((thread(capy)["wipScope"], thread(capy)["wipUsed"]), ("thread", 1))
        many = [row for n in range(8) for row in self.chain(100 * n + 1, f"capy/m{n}", size=2)]
        self.assertEqual((thread(many)["allowed"], thread(many)["wipScope"], thread(many)["wipUsed"]), (False, "producer", 8))

    def test_the_inventory_read_carries_each_base(self):
        self.assertIn("headRefName baseRefName", pr_wip.OPEN_PRS_QUERY)


class WipCapCommand(unittest.TestCase):
    def test_cli_reads_the_inventory_and_exits_3_at_the_cap(self):
        prs = [pr(n, f"codex/jov-{n}") for n in range(12)]
        policy = {**POLICY, "caps": {"codex": 8}}
        with patch.object(pr_wip, "observe_capacity", return_value=HEALTHY), patch.object(pr_wip, "load_policy", return_value=policy), \
                patch.object(pr_wip, "fetch_open_prs", return_value=prs), patch("sys.stdout", new_callable=io.StringIO) as output:
            self.assertEqual(pr_wip.main(["admit", "--branch", "codex/jov-99", "--session", ""]), 3)
        self.assertEqual(json.loads(output.getvalue())["reason"], "wip-cap")

    def test_cli_counts_a_per_session_producer_by_its_marker(self):
        policy = {**POLICY, "caps": {"claude": 60}, "perSession": ["claude"], "perSessionCap": 3}
        with patch.object(pr_wip, "observe_capacity", return_value=HEALTHY), patch.object(pr_wip, "load_policy", return_value=policy), \
                patch.object(pr_wip, "fetch_open_prs", return_value=[pr(n, f"claude/x-{n}") for n in range(30)]), \
                patch.object(pr_wip, "fetch_session_prs", return_value=[pr(1, "claude/x-1")]) as session, \
                patch("sys.stdout", new_callable=io.StringIO):
            self.assertEqual(pr_wip.main(["admit", "--branch", "claude/new", "--session", "session_abc123"]), 0)
        session.assert_called_once_with("session_abc123")

    def test_session_search_rejects_unsafe_ids(self):
        self.assertIsNone(pr_wip.fetch_session_prs('x" OR', run_gh=lambda *a, **k: self.fail("no call")))


class WipCapLaneBudget(unittest.TestCase):
    def test_a_lane_at_its_wip_cap_takes_no_new_issue(self):
        import lane_runner as lane
        cap = pr_wip.cap_for("codex", pr_wip.load_policy())
        prs = [pr(n, f"codex/jov-{n}-20261101") for n in range(cap + 4)]
        full = lane.new_issue_budget("codex", 3, prs, capacity=HEALTHY)
        self.assertEqual((full["allowed"], full["reason"], full["wip"], full["wipCap"]), (False, "wip-cap", cap + 4, cap))
        self.assertTrue(full["capacity"]["landFirst"])
        room = lane.new_issue_budget("codex", 3, prs[:cap - 1], capacity=HEALTHY)
        self.assertEqual((room["allowed"], room["reason"]), (True, "within-budget"))
        exhausted = {"allowed": False, "known": True, "reason": "github-quota:core", "blockers": ["github-quota:core"]}
        self.assertFalse(lane.new_issue_budget("codex", 3, prs[:1], capacity=exhausted)["allowed"])
        self.assertEqual(lane.new_issue_budget("codex", 0, prs, capacity=HEALTHY)["reason"], "provider-disabled")

    def test_a_lane_sharing_the_claude_prefix_is_held_by_the_producer_backstop(self):
        import lane_runner as lane
        cap = pr_wip.cap_for("claude", pr_wip.load_policy())
        sessions = [pr(n, f"claude/thread-{n}") for n in range(cap - 1)]
        self.assertTrue(lane.new_issue_budget("claude", 2, sessions, capacity=HEALTHY)["allowed"])
        full = lane.new_issue_budget("claude", 2, sessions + [pr(900, "claude/jov-9-20261122")], capacity=HEALTHY)
        self.assertEqual((full["allowed"], full["reason"]), (False, "wip-cap"))
        self.assertTrue(full["capacity"]["landFirst"])


if __name__ == "__main__":
    unittest.main()
