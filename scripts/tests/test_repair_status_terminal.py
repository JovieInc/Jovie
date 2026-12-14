import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts.tests import test_execution_attempt as ledger_fixture
from scripts.tests import test_lane_runner as lane_fixture

lane = lane_fixture.lane
attempt = ledger_fixture.attempt


class RepairStatusTerminalTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.host = lane.Host(state=Path(tmp.name), repo=Path(tmp.name))

    def test_signalled_repair_finishes_as_canceled_not_green(self):
        coord = {"kind": "local-test"}
        ident = attempt.identity("pr-remediation", {"pr": 5}, {"headSha": "a" * 40})
        claim = attempt.claim(self.host.state / "runs" / "execution-attempts.jsonl", ident,
                              ledger_fixture.owner(), ledger_fixture.policy(), {}, coordination=coord)
        opened = {"ident": ident, "fence": claim["fencingToken"], "coordination": coord}
        row = lane.end_abandoned_attempt(self.host, opened, lane.RunStopped("signal:15"))
        self.assertEqual((row["terminalState"], row["failureClass"]), ("canceled", "repair_canceled"))
        self.assertEqual(attempt.status_state(row), "failure")
        path = self.host.state / "runs" / "execution-attempts.jsonl"
        retry = attempt.claim(path, ident, ledger_fixture.owner(), ledger_fixture.policy(), {}, coordination=coord)
        self.assertEqual((retry["admitted"], retry["reason"]), (False, "generation_terminal"))
        with self.assertRaisesRegex(RuntimeError, "stale-fencing-token"):
            attempt.finish(path, ident, claim["fencingToken"], "succeeded", {}, coordination=coord)

    def recovery_fixture(self):
        fixture = lane_fixture.PreservedRecoveryTest(
            "test_published_preserved_checkout_is_retired_and_the_repair_does_work"
        )
        fixture.setUp()
        self.addCleanup(fixture.doCleanups)
        return fixture

    def test_queued_preserved_repair_is_red_but_admits_its_successor(self):
        fixture = self.recovery_fixture()
        prior = fixture.cancelled_predecessor()
        self.assertEqual(prior["cancellation"]["reason"], "target-pr-queued")
        attempts_path = fixture.host.state / "runs" / "execution-attempts.jsonl"
        paused = lane.execution_attempt._rows(attempts_path)[-1]
        self.assertEqual(
            (paused["result"], paused["failureClass"], paused["terminalState"], paused["retryDecision"]),
            ("failed_known", "repair_queue_paused", None, "retry"),
        )
        self.assertEqual(lane.execution_attempt.status_state(paused), "failure")

        ran = []

        def agent(cmd, cwd, log, timeout, **kwargs):
            ran.append(cwd)
            return lane_fixture.SimpleNamespace(returncode=0)

        with lane_fixture.patch.object(lane, "run_agent", side_effect=agent):
            receipt = lane.fix_red_pr(
                fixture.host, "codex", {"cmd": ["true"]}, fixture.pr
            )

        self.assertEqual(receipt["verdict"], "fix-no-change")
        self.assertEqual(len(ran), 1)
        finished = lane.execution_attempt._rows(attempts_path)[-1]
        self.assertEqual(finished["attempt"], 2)
        self.assertEqual(finished["identityDigest"], paused["identityDigest"])
        self.assertNotEqual(finished["fencingToken"], paused["fencingToken"])

    def test_queue_pause_without_a_matching_preserved_marker_is_terminal(self):
        fixture = self.recovery_fixture()
        preserve = lane.preserve_repair

        def mismatch(worktree, receipt):
            preserve(worktree, receipt)
            (worktree / lane.disk_guard.PRESERVED_REPAIR).write_text('{"runId":"unrelated"}')

        with patch.object(lane, "preserve_repair", side_effect=mismatch):
            prior = fixture.cancelled_predecessor()
        self.assertEqual(prior["execution"]["terminalState"], "canceled")
        self.assertEqual(attempt.status_state(prior["execution"]), "failure")

    def test_queued_but_superseded_head_does_not_reopen_a_generation(self):
        fixture = self.recovery_fixture()
        live = {**fixture.live, "isInMergeQueue": True, "headRefOid": "a" * 40}
        stopped = lane.RepairStopped("target-pr-queued", live, "agent-running")
        with patch.object(lane, "run_agent", side_effect=stopped):
            prior = lane.fix_red_pr(fixture.host, "codex", {"cmd": ["true"]}, fixture.pr)
        self.assertEqual(prior["execution"]["terminalState"], "canceled")
        self.assertEqual(attempt.status_state(prior["execution"]), "failure")

    def test_repeat_queue_pause_still_quarantines_the_same_failure(self):
        fixture = self.recovery_fixture()
        first = fixture.cancelled_predecessor()
        second = fixture.cancelled_predecessor()
        self.assertEqual(first["execution"]["failureFingerprint"], second["execution"]["failureFingerprint"])
        self.assertEqual(second["execution"]["terminalState"], "quarantined")
        self.assertEqual(attempt.status_state(second["execution"]), "failure")

    def test_periodic_doctor_sweeps_without_an_idle_worker(self):
        sha = "a" * 40
        def live(head):
            return {"kind": "github-status", "repository": "JovieInc/Jovie", "sha": head}

        candidate = {"number": 5, "headRefOid": sha, "rollup": "FAILURE"}
        with patch.object(lane.doctor, "run"), \
                patch.object(lane, "codex_lane_module", return_value=None), \
                patch.object(lane, "open_prs_summary", return_value=[candidate]), \
                patch.object(lane, "execution_coordination", side_effect=live), \
                patch.object(lane.execution_attempt, "finalize_stale_statuses",
                             return_value=[{"outcome": "expired"}]) as finalize:
            self.assertEqual(lane.run_doctor(self.host), 0)
            finalize.assert_called_once()
            self.assertEqual(finalize.call_args.args[1], live(sha))

    def test_execution_failure_posts_red_without_consuming_its_retry(self):
        fixture = ledger_fixture.StaleStatusSweepTest()
        self.addCleanup(fixture.doCleanups)
        fixture.setUp()
        fixture.publish(fixture.local(finish="repair_execution_failed"), legacy=False)
        self.assertEqual([status["state"] for status in fixture.statuses], ["pending", "pending", "failure"])
        self.assertEqual(fixture.sweep(200), [])
        retried = attempt.claim(fixture.dir / "retry.jsonl", fixture.ident, ledger_fixture.owner(),
                                ledger_fixture.policy(leaseSeconds=50, wallSeconds=1000),
                                {"triggerId": "retry"}, 400, fixture.coord)
        self.assertTrue(retried["admitted"])
        self.assertEqual(retried["attempt"], 2)
