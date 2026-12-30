"""Recover missing production workflow invocations without duplicate or false health receipts."""
import fcntl
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/lanes"))
import continuity_clock as clock
import credentials_spend
import redact as redact_mod

NOW = 1790860000.0


# Hermetic by construction: these tests run on the lanes host, which has real
# credentials in its environment and may own the credentials-spend job. Scrub every
# secret-named variable for the whole module and refuse any unmocked spawn of that job,
# so a failing assertion can never print a real value or reach a real provider.
_ENV_PATCH = None
_REAL_POPEN = subprocess.Popen


def _guarded_popen(args, *a, **kw):
    if "credentials-spend-check" in " ".join(map(str, args)):
        raise AssertionError("test spawned the real credentials-spend job")
    return _REAL_POPEN(args, *a, **kw)


def setUpModule():
    global _ENV_PATCH
    scrubbed = {k: v for k, v in os.environ.items() if not redact_mod.SECRET_NAME.search(k)}
    _ENV_PATCH = patch.dict(os.environ, scrubbed, clear=True)
    _ENV_PATCH.start()
    patcher = patch.object(subprocess, "Popen", _guarded_popen)
    patcher.start()
    unittest.addModuleCleanup(patcher.stop)
    unittest.addModuleCleanup(_ENV_PATCH.stop)


def run_row(age=3600, **fields):
    return {"id": 123, "created_at": datetime.fromtimestamp(NOW-age, timezone.utc).isoformat(),
            "head_branch": "main", "event": "schedule", "status": "completed", **fields}


class ClockTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name)
        self.calls = []
        self.rows = [run_row()]
        self.get_error = None
        self.post_error = None
        self.old_active = []

    def api(self, args, **kwargs):
        self.calls.append(args)
        self.assertEqual(kwargs["timeout"], 10)
        if "POST" in args:
            if self.post_error:
                raise self.post_error
            return SimpleNamespace(returncode=0, stdout="", stderr="")
        if self.get_error:
            raise self.get_error
        rows = self.old_active if "status=in_progress" in args[-1] else self.rows
        return SimpleNamespace(returncode=0, stdout=json.dumps({"workflow_runs": rows}), stderr="")

    def tick(self, **kwargs):
        kwargs.setdefault("clocks", (clock.CONTINUITY,))
        return clock.tick(self.path, hostname="gem", run=self.api, now=NOW, **kwargs)

    def saved(self):
        return json.loads((self.path / "continuity-clock.json").read_text())

    def test_overdue_run_requests_only_fixed_workflow_main_and_does_not_claim_health(self):
        result = self.tick()
        self.assertEqual(result["status"], "dispatch-requested")
        self.assertEqual(len(self.calls), 3)
        # repository_dispatch: the Jovie Bot token lacks actions:write (workflow_dispatch 403).
        self.assertEqual(self.calls[-1], ["gh", "api", "--method", "POST",
            "repos/JovieInc/Jovie/dispatches", "-f", "event_type=clock_production_continuity"])
        self.assertEqual(self.saved()["lastResult"], result)
        self.assertNotIn("healthy", json.dumps(result))
        self.assertEqual(self.tick()["status"], "cooldown")
        self.assertEqual(len(self.calls), 3)

    def test_daily_truth_only_counts_clock_dispatches(self):
        truth = next(c for c in clock.CLOCKS if c.name == "dogfoodTruth")
        self.assertFalse(truth.github_cron)
        self.assertEqual(truth.interval_s, 86400)
        self.rows = [run_row(86400, event="repository_dispatch")]
        self.tick(clocks=(truth,))
        self.assertIn("synthetic-monitoring.yml/runs?branch=main&event=repository_dispatch", self.calls[0][-1])
        self.assertIn("event=repository_dispatch&status=in_progress", self.calls[1][-1])
        self.assertEqual(self.calls[2][-1], "event_type=clock_dogfood_truth")
        self.assertEqual(self.tick(clocks=(truth,))["clocks"][truth.name]["status"], "cooldown")

    def test_main_red_eject_clock_reads_only_clock_runs_and_dispatches_when_due(self):
        eject = next(entry for entry in clock.CLOCKS if entry.name == "mainRedEject")
        self.assertEqual(eject.interval_s, 300)
        self.rows = [run_row(300, event="repository_dispatch")]
        self.assertEqual(self.tick(clocks=(eject,))["clocks"][eject.name]["status"], "dispatch-requested")
        self.assertIn("event=repository_dispatch", self.calls[0][-1])
        self.assertIn("event=repository_dispatch&status=in_progress", self.calls[1][-1])
        self.assertEqual(self.calls[2][-1], "event_type=clock_main_red_eject")
        self.assertEqual(self.tick(clocks=(eject,))["clocks"][eject.name]["status"], "cooldown")
        self.assertEqual(len(self.calls), 3)

    def test_auto_ready_clock_filters_both_reads_to_missed_draft_sweep_runs(self):
        sweep = next(entry for entry in clock.CLOCKS if entry.name == "autoReadyGreenDrafts")
        self.assertEqual(sweep.interval_s, 1200)
        self.rows = [run_row(1200, event="repository_dispatch")]
        result = self.tick(clocks=(sweep,))
        self.assertEqual(result["clocks"]["autoReadyGreenDrafts"]["status"], "dispatch-requested")
        self.assertTrue(all("&event=repository_dispatch" in call[-1] for call in self.calls[:2]))
        self.assertEqual(self.calls[2][-1], "event_type=clock_auto_ready_green_drafts")

    def test_historical_workflow_run_trigger_does_not_block_current_clock_recovery(self):
        # PR19436 removed workflow_run, but GitHub still returns those old runs.
        self.rows = [run_row(), run_row(172800, event="workflow_run")]
        self.assertEqual(self.tick()["status"], "dispatch-requested")

    def test_recent_completed_run_needs_no_recovery_including_dispatch_event(self):
        for event in ("schedule", "workflow_dispatch", "repository_dispatch"):
            with self.subTest(event=event):
                self.rows = [run_row(30, event=event)]
                result = clock.observe(self.api, NOW)
                self.assertEqual(result["status"], "current")
        self.assertTrue(all("POST" not in call for call in self.calls))

    def test_any_active_run_prevents_duplicate_even_behind_a_newer_completed_run(self):
        for status in ("queued", "in_progress", "requested", "waiting", "pending"):
            self.rows = [run_row(), run_row(7200, status=status)]
            self.assertEqual(clock.observe(self.api, NOW)["status"], "active")
        self.assertEqual(len(self.calls), 5)

    def test_ghost_run_stuck_active_for_days_does_not_block_the_clock(self):
        # sentry-autofix-recurrence run 37655501164: "queued" since 2026-10-07, uncancellable.
        self.rows = [run_row(), run_row(6 * 86400, status="queued")]
        self.assertEqual(clock.observe(self.api, NOW)["status"], "overdue")
        self.assertEqual(self.tick()["status"], "dispatch-requested")

    def test_empty_malformed_wrong_branch_or_unexpected_run_fails_closed(self):
        for rows in ([], None, {}, [None], [run_row(head_branch="other")],
                     [run_row(event="push")], [run_row(status="unknown")],
                     [run_row(created_at="bad")], [run_row(-3600)], [run_row(id=None)]):
            self.rows = rows
            with self.subTest(rows=rows), self.assertRaises((ValueError, TypeError)):
                clock.observe(self.api, NOW)
        self.assertTrue(all("POST" not in call for call in self.calls))

    def test_running_invocation_outside_recent_window_prevents_dispatch(self):
        self.old_active = [run_row(86400, status="in_progress")]
        self.assertEqual(self.tick()["status"], "active")
        self.assertEqual(len(self.calls), 2)

    def test_unobservable_active_window_prevents_dispatch(self):
        self.old_active = None
        self.assertEqual(self.tick()["status"], "failed")
        self.assertEqual(len(self.calls), 2)

    def test_api_errors_never_dispatch_and_leave_bounded_failure_receipt(self):
        self.get_error = subprocess.TimeoutExpired("gh", 10)
        result = self.tick()
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["error"], "TimeoutExpired")
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.tick()["status"], "cooldown")

    def test_failed_observe_retries_soon_instead_of_a_full_interval(self):
        # JOV-12812: the hourly summerCanary's 03:38 observe failed on 2026-11-16 and the
        # clock idled the whole 3600s until 04:39 -- a 2-hour dark gap in monitoring.
        canary = next(c for c in clock.CLOCKS if c.name == "summerCanary")
        self.get_error = subprocess.TimeoutExpired("gh", 10)
        result = clock.tick(self.path, "gem", self.api, NOW, clocks=(canary,))
        result = result["clocks"][canary.name]
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["error"], "TimeoutExpired")
        state = json.loads((self.path / canary.state_file).read_text())
        self.assertEqual(state["nextAttemptAt"], NOW + clock.UNCERTAIN_S)
        self.assertEqual(state["lastResult"], result)
        self.calls.clear()
        self.get_error = None
        # The short window re-observes (and dispatches when due) instead of idling for
        # another full hour.
        self.assertEqual(clock.tick(self.path, "gem", self.api, NOW + clock.UNCERTAIN_S,
                                    clocks=(canary,))["clocks"][canary.name]["status"], "dispatch-requested")

    def test_failed_observe_never_waits_longer_than_the_clocks_own_interval(self):
        self.get_error = subprocess.TimeoutExpired("gh", 10)
        self.assertEqual(self.tick()["status"], "failed")
        self.assertEqual(self.saved()["nextAttemptAt"], NOW + 900)
        runner = next(c for c in clock.CLOCKS if c.name == "runnerHeartbeat")
        self.tick(clocks=(runner,))
        saved = json.loads((self.path / runner.state_file).read_text())
        self.assertEqual(saved["nextAttemptAt"], NOW + runner.interval_s)

    def test_successful_observe_keeps_the_interval_cadence(self):
        canary = next(c for c in clock.CLOCKS if c.name == "summerCanary")
        state = lambda: json.loads((self.path / canary.state_file).read_text())
        # A current run is checked again when that run becomes due: not
        # immediately, and not a second full interval after this tick.
        self.rows = [run_row(30)]
        self.assertEqual(clock.tick(self.path, "gem", self.api, NOW, clocks=(canary,))["clocks"][canary.name]["status"], "current")
        self.assertEqual(state()["nextAttemptAt"], NOW + canary.interval_s - 30)
        # A successful dispatch also returns the clock to its interval cadence.
        self.rows = [run_row(canary.interval_s)]
        self.assertEqual(clock.tick(self.path, "gem", self.api, NOW + canary.interval_s,
                                    clocks=(canary,))["clocks"][canary.name]["status"], "dispatch-requested")
        self.assertEqual(state()["nextAttemptAt"], NOW + 2 * canary.interval_s)

    def test_mid_interval_push_wakes_when_that_heartbeat_goes_due(self):
        # JOV-9993: security-advisory-loop's 04:28Z push was still inside the
        # 4h interval at the next tick, so the clock slept another full 4h.
        # Liveness then saw 314m of silence against a 300m budget.
        advisory = next(c for c in clock.CLOCKS if c.name == "securityAdvisory")
        age = 84 * 60
        self.rows = [run_row(age, event="push", id=44458554825)]
        result = clock.tick(self.path, "gem", self.api, NOW, clocks=(advisory,))
        seen = result["clocks"][advisory.name]
        self.assertEqual(seen["status"], "current")
        state = json.loads((self.path / advisory.state_file).read_text())
        due_at = NOW + (advisory.interval_s - age)
        self.assertEqual(state["nextAttemptAt"], due_at)
        self.assertFalse(any("POST" in call for call in self.calls))
        self.assertEqual(
            clock.tick(self.path, "gem", self.api, due_at - 61, clocks=(advisory,))["clocks"][advisory.name]["status"],
            "cooldown",
        )
        # The old full-interval sleep is still in cooldown here. Due-aligned
        # wake dispatches once the push is interval - slack old.
        woken = clock.tick(self.path, "gem", self.api, due_at - 60, clocks=(advisory,))
        self.assertEqual(woken["clocks"][advisory.name]["status"], "dispatch-requested")

    def test_nonzero_or_invalid_json_get_fails_closed(self):
        for response in (SimpleNamespace(returncode=1, stdout="secret", stderr="secret"),
                         SimpleNamespace(returncode=0, stdout="invalid", stderr="")):
            with self.assertRaises((RuntimeError, ValueError)):
                clock.observe(lambda *a, **kw: response, NOW)

    def test_uncertain_post_is_rate_limited_and_not_replayed_by_a_new_process(self):
        self.post_error = subprocess.TimeoutExpired("gh", 10)
        self.assertEqual(self.tick()["status"], "dispatch-uncertain")
        self.assertEqual(self.saved()["nextAttemptAt"], NOW + 900)
        self.assertEqual(clock.tick(self.path, "gem", self.api, NOW+600, clocks=(clock.CONTINUITY,))["status"], "cooldown")
        self.assertEqual(len(self.calls), 3)

    def test_rejected_post_retains_uncertain_receipt_without_sensitive_output(self):
        def reject(args, **kw):
            if "POST" in args:
                return SimpleNamespace(returncode=1, stdout="secret", stderr="secret")
            return self.api(args, **kw)
        result = clock.tick(self.path, "gem", reject, NOW, clocks=(clock.CONTINUITY,))
        self.assertEqual(result["status"], "dispatch-uncertain")
        self.assertNotIn("secret", json.dumps(result))

    def test_corrupt_or_future_local_state_never_resets_the_dispatch_budget(self):
        path = self.path / "continuity-clock.json"
        for body in ("broken", "[]", json.dumps({"schema": "wrong"}),
                     json.dumps({"schema": clock.SCHEMA, "nextAttemptAt": "NaN"}),
                     json.dumps({"schema": clock.SCHEMA, "nextAttemptAt": NOW+99999})):
            path.write_text(body)
            self.assertEqual(self.tick()["status"], "state-unobservable")
            self.assertEqual(path.read_text(), body)
        self.assertEqual(self.calls, [])

    def test_other_hosts_and_contending_tick_cannot_dispatch(self):
        self.assertEqual(clock.tick(self.path / "absent", "mac", self.api, NOW)["status"], "not-owner")
        self.assertFalse((self.path / "absent").exists())
        with (self.path / "continuity-clock.lock").open("w") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.assertEqual(self.tick()["status"], "busy")
        self.assertEqual(self.calls, [])

    def test_disk_denial_still_checks_production_without_launching_workers(self):
        import lane_runner as lane
        with patch.object(lane.disk_guard, "check", return_value={"admitted": False}), \
             patch.object(lane, "open_prs_summary", return_value=[]), \
             patch.object(lane.continuity_clock, "tick", return_value={"status": "current"}) as probe, \
             patch.object(lane.credentials_spend, "tick", return_value={"status": "selftest-skipped"}), \
             patch.object(lane.doctor, "run"), patch.object(lane.subprocess, "Popen") as spawn:
            host = lane.Host(state=self.path, repo=self.path)
            self.assertEqual(lane.dispatch(host), 1)
            probe.assert_called_once_with(self.path, lane.HOST)
            spawn.assert_not_called()
            self.assertEqual(json.loads((self.path / "tick.json").read_text())["continuity"], {"status": "current"})

    def test_clock_error_does_not_prevent_existing_doctor_receipt(self):
        import lane_runner as lane
        with patch.object(lane.continuity_clock, "tick", side_effect=OSError("secret")), \
             patch.object(lane, "open_prs_summary", return_value=[]), \
             patch.object(lane.doctor, "run") as doctor:
            self.assertEqual(lane.finish_dispatch(lane.Host(state=self.path, repo=self.path), {"error": None}), 0)
            doctor.assert_called_once()
            receipt = json.loads((self.path / "tick.json").read_text())
            self.assertEqual(receipt["continuity"], {"status": "failed", "error": "OSError"})


class CadenceClocksTest(unittest.TestCase):
    """GitHub delivered sub-daily crons about every 6 h; the tick drives each cadence."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name)
        self.calls = []
        self.age = {}

    def api(self, args, **kwargs):
        self.calls.append(args)
        if "POST" in args:
            return SimpleNamespace(returncode=0, stdout="", stderr="")
        if "status=in_progress" in args[-1]:
            return SimpleNamespace(returncode=0, stdout=json.dumps({"workflow_runs": []}), stderr="")
        workflow = args[-1].split("/workflows/", 1)[1].split("/", 1)[0]
        event = "push" if workflow == "runner-heartbeat.yml" else "schedule"
        rows = [run_row(self.age.get(workflow, 21600), event=event)]
        return SimpleNamespace(returncode=0, stdout=json.dumps({"workflow_runs": rows}), stderr="")

    def posts(self):
        return [call[-1] for call in self.calls if "POST" in call]

    @unittest.skipUnless(
        (ROOT / ".github/workflows").is_dir()
        and (ROOT / "canon/automation-registry.jsonl").is_file(),
        "release trees carry no workflows or automation registry",
    )
    def test_daily_evidence_clocks_preserve_manual_runs_and_deadman_receipts(self):
        registry = {row["id"]: row for row in map(json.loads,
            (ROOT / "canon/automation-registry.jsonl").read_text().splitlines()) if "id" in row}
        daily = {"nightlyTests", "e2eFullMatrix", "testCoverageAudit"}
        selected = [c for c in clock.CLOCKS if c.name in daily]
        self.assertEqual({c.name for c in selected}, daily)
        for c in selected:
            with self.subTest(workflow=c.workflow):
                self.assertEqual(c.interval_s, 86400)
                self.assertFalse(c.github_cron)
                workflow = (ROOT / ".github/workflows" / c.workflow).read_text()
                triggers = workflow.split("\non:\n", 1)[1].split("\npermissions:", 1)[0]
                self.assertIn("  workflow_dispatch:\n", triggers)
                self.assertNotIn("  push:\n", triggers)
                self.assertNotIn("  schedule:\n", triggers)
                row = registry[f"lanes-clock:{c.workflow.removesuffix('.yml')}"]
                self.assertEqual(row["trigger"]["clock"], c.name)
                self.assertEqual(row["clock"]["scheduler"], "gem:lanes-tick")
                self.assertGreaterEqual(len(row["clock"]["whyNotEvent"]), 30)
                self.assertEqual(row["receipt"]["workflow"], c.workflow)
                self.assertEqual(row["maxStalenessMinutes"], 36 * 60)
                self.assertIn(c.state_file, row["receipt"]["location"])

    def test_daily_evidence_dispatches_when_due_and_manual_run_refreshes_cadence(self):
        for c in clock.CLOCKS:
            if c.name not in {"nightlyTests", "e2eFullMatrix", "testCoverageAudit"}:
                continue
            with self.subTest(workflow=c.workflow):
                self.calls.clear()
                self.age[c.workflow] = 25 * 3600
                result = clock.tick(self.path, "gem", self.api, NOW, clocks=(c,))
                self.assertEqual(result["clocks"][c.name]["status"], "dispatch-requested")
                self.assertEqual(self.posts(), [f"event_type={c.event_type}"])
                self.assertTrue((self.path / c.state_file).exists())
                page = lambda run, args: json.dumps({"workflow_runs": [
                    run_row(30, event="workflow_dispatch")]})
                with patch.object(clock, "api", side_effect=page):
                    self.assertEqual(clock.observe(None, NOW, c)["status"], "current")

    @unittest.skipUnless((ROOT / ".github/workflows").is_dir(), "release trees carry no workflows")
    def test_each_workflow_has_a_listening_trigger_and_a_kept_backstop_cron(self):
        # Plain text, no PyYAML: the Gem release self-test runs this file too.
        self.assertEqual(len({c.event_type for c in clock.CLOCKS}), len(clock.CLOCKS))
        for c in clock.CLOCKS:
            with self.subTest(workflow=c.workflow):
                text = (ROOT / ".github/workflows" / c.workflow).read_text()
                dispatch = re.search(
                    r"^  repository_dispatch:\n    types: \[([^\]\n]+)\]$", text, re.MULTILINE
                )
                self.assertIsNotNone(dispatch, "workflow must declare repository_dispatch types")
                self.assertIn(c.event_type, [event.strip() for event in dispatch.group(1).split(",")])
                self.assertEqual(text.count("repository_dispatch:"), 1)
                if not c.github_cron:
                    self.assertNotIn("  schedule:\n", text, "github_cron=False means no backstop cron")
                    continue
                self.assertIn("  schedule:\n", text, "the GitHub cron stays as a backstop")
                # A job gated to the schedule must also run on the clock event; only the
                # heartbeat's own schedule-only dispatch job is exempt.
                for condition in re.findall(r"^    if: (.*)$", text, re.MULTILINE):
                    if "'schedule'" in condition and "github.event_name == 'schedule'" != condition:
                        self.assertIn("'repository_dispatch'", condition)

    def test_stale_workflows_are_dispatched_once_on_their_own_intervals(self):
        self.age = {"stale-branch-sweep.yml": 8 * 86400, "vs-linktree-claims.yml": 8 * 86400,
                    "postdeploy-probes.yml": 13 * 3600, "synthetic-monitoring.yml": 25 * 3600,
                    "nightly-tests.yml": 25 * 3600, "e2e-full-matrix.yml": 25 * 3600,
                    "test-coverage-audit.yml": 25 * 3600, "release-flag-sweep.yml": 25 * 3600}
        result = clock.tick(self.path, "gem", self.api, NOW)
        self.assertEqual(result["status"], "dispatch-requested")
        self.assertEqual(set(result["clocks"]), {c.name for c in clock.CLOCKS[1:]})
        self.assertEqual(sorted(self.posts()), sorted(f"event_type={c.event_type}" for c in clock.CLOCKS))
        self.calls.clear()
        # Five minutes later only the five-minute clocks are due again.
        clock.tick(self.path, "gem", self.api, NOW + 290)
        self.assertEqual(self.posts(), ["event_type=clock_main_red_eject"])
        self.calls.clear()
        clock.tick(self.path, "gem", self.api, NOW + 600)
        self.assertEqual(sorted(self.posts()), sorted([
            "event_type=clock_main_red_eject",
            "event_type=clock_runner_heartbeat",
            "event_type=clock_runner_health_monitor"]))

    def test_continuity_backstop_is_scoped_to_dispatches(self):
        self.assertEqual(clock.CONTINUITY.interval_s, 1800)
        self.assertEqual(clock.CONTINUITY.run_event, "repository_dispatch")
        self.assertEqual([c.interval_s for c in clock.CLOCKS if c.name.startswith("runner")], [600, 600])

    def test_a_never_run_cronless_workflow_is_due_but_a_cron_backstopped_one_fails_closed(self):
        sweep = next(c for c in clock.CLOCKS if c.name == "staleBranchSweep")
        empty = lambda total: (lambda run, args: json.dumps({"total_count": total, "workflow_runs": []}))
        with patch.object(clock, "api", side_effect=empty(0)):
            self.assertEqual(clock.observe(None, NOW, sweep)["status"], "overdue")
            with self.assertRaises(ValueError):
                clock.observe(None, NOW, clock.CONTINUITY)
        with patch.object(clock, "api", side_effect=empty(None)), self.assertRaises(ValueError):
            clock.observe(None, NOW, sweep)  # a page without total_count proves nothing

    def test_a_fresh_run_from_any_trigger_skips_its_dispatch(self):
        self.age = {"runner-heartbeat.yml": 30, "cost-anomaly-gate.yml": 120}
        result = clock.tick(self.path, "gem", self.api, NOW)
        self.assertEqual(result["clocks"]["runnerHeartbeat"]["status"], "current")
        self.assertEqual(result["clocks"]["costAnomaly"]["status"], "current")
        self.assertNotIn("event_type=clock_runner_heartbeat", self.posts())

    def test_ignored_triggers_neither_refresh_nor_invalidate_a_clock(self):
        cert = next(c for c in clock.CLOCKS if c.name == "prodGoldenPathCert")
        page = lambda rows: (lambda run, args: json.dumps(
            {"workflow_runs": []} if "status=in_progress" in args[-1]
            else {"total_count": len(rows), "workflow_runs": rows}))
        promotions = [run_row(age=60, id=7, event="workflow_run")]
        with patch.object(clock, "api", side_effect=page(promotions)):
            self.assertEqual(clock.observe(None, NOW, cert)["status"], "overdue")
        with patch.object(clock, "api", side_effect=page(
                promotions + [run_row(age=3600, id=8, event="repository_dispatch")])):
            self.assertEqual(clock.observe(None, NOW, cert)["status"], "current")
        with patch.object(clock, "api", side_effect=page(
                promotions + [run_row(age=13 * 3600, id=9, event="repository_dispatch")])):
            self.assertEqual(clock.observe(None, NOW, cert)["status"], "overdue")

    def test_one_broken_clock_state_leaves_the_others_running(self):
        (self.path / "cost-anomaly-clock.json").write_text("broken")
        result = clock.tick(self.path, "gem", self.api, NOW)
        self.assertEqual(result["clocks"]["costAnomaly"]["status"], "state-unobservable")
        self.assertEqual(result["clocks"]["sentryRecurrence"]["status"], "dispatch-requested")
        self.assertNotIn("event_type=clock_cost_anomaly_gate", self.posts())

    def test_other_hosts_dispatch_nothing(self):
        self.assertEqual(clock.tick(self.path, "mac", self.api, NOW)["status"], "not-owner")
        self.assertEqual(self.calls, [])




class CredentialsSpendTickTest(unittest.TestCase):
    """The six-hourly credentials/spend check runs from the release with a scrubbed env."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name)
        self.state, self.release, self.home = root / "state", root / "release", root / "home"
        self.state.mkdir()
        (self.release / "scripts").mkdir(parents=True)
        (self.release / credentials_spend.SCRIPT).write_text("// fixture\n")
        self.calls = []
        env = patch.dict(credentials_spend.os.environ, {"PATH": "/usr/bin", "LINEAR_API_KEY": "secret",
                                                        "GH_TOKEN": "secret"}, clear=True)
        env.start()
        self.addCleanup(env.stop)
        no_app = patch.object(credentials_spend, "app_access_token", return_value=None)  # never the host's
        no_app.start()
        self.addCleanup(no_app.stop)

    def run_check(self, returncode=0, stdout=None):
        def run(args, **kwargs):
            self.calls.append((args, kwargs))
            return SimpleNamespace(returncode=returncode, stdout=stdout if stdout is not None else json.dumps(
                {"findings": [{"severity": "high"}, {"severity": "high"}, {"severity": "low"}]}), stderr="boom")
        return run

    def test_due_run_records_counts_and_waits_six_hours(self):
        result = credentials_spend.tick(self.state, self.release, run=self.run_check(), now=NOW, home=self.home,
                                        linear_token=lambda _state: None)
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["filing"], "unavailable")
        self.assertEqual(result["bySeverity"], {"high": 2, "low": 1})
        [(args, kwargs)] = self.calls
        self.assertEqual(args[:3], ["node", str(self.release / credentials_spend.SCRIPT), "--live"])
        self.assertIn(str(credentials_spend.receipt_path(self.home)), args)
        self.assertNotIn("--file-linear", args)
        self.assertEqual(sorted(kwargs["env"]), ["HOME", "LANES_LINEAR_APP_STATUS", "PATH"], "only redacted metadata reaches the check")
        state = json.loads((self.state / credentials_spend.STATE_FILE).read_text())
        self.assertEqual(state["nextAttemptAt"], NOW + credentials_spend.INTERVAL_S)
        self.assertEqual(credentials_spend.tick(self.state, self.release, run=self.run_check(), now=NOW + 3600,
                                                home=self.home, linear_token=lambda _state: None)["status"], "current")
        self.assertEqual(len(self.calls), 1)

    def test_redacted_token_metadata_is_observed_after_the_existing_filing_token_read(self):
        import linear_app_token
        def access(_state):
            (self.state / linear_app_token.CACHE_NAME).write_text(json.dumps({
                "schema": linear_app_token.SCHEMA, "scope": linear_app_token.SCOPE,
                "accessToken": "must-not-escape", "client": "private-client-tag",
                "expiresAt": NOW + 29 * 86400,
            }))
            return "app-access"
        credentials_spend.tick(self.state, self.release, run=self.run_check(), now=NOW,
                               home=self.home, linear_token=access)
        env = self.calls[0][1]["env"]
        raw = env["LANES_LINEAR_APP_STATUS"]
        self.assertNotIn("must-not-escape", raw)
        self.assertNotIn("private-client-tag", raw)
        self.assertEqual(json.loads(raw), {
            "schema": "jovie.linear-app-status/v1", "observedAt": credentials_spend._iso(NOW),
            "available": True, "scopeMatches": True, "expiresInS": 29 * 86400,
            "mintFailed": False,
        })

    def test_missing_and_failed_cache_metadata_stays_visible_without_minting(self):
        import linear_app_token
        with patch.object(linear_app_token, "mint", side_effect=AssertionError("no mint")):
            missing = credentials_spend.app_token_status(self.state, NOW, False)
            self.assertFalse(missing["available"])
            self.assertIsNone(missing["expiresInS"])
            (self.state / linear_app_token.CACHE_NAME).write_text(json.dumps({
                "schema": linear_app_token.SCHEMA, "scope": linear_app_token.SCOPE,
                "mintFailedAt": NOW, "mintError": "never-echo-this",
            }))
            failed = credentials_spend.app_token_status(self.state, NOW, False)
            self.assertTrue(failed["mintFailed"])
            self.assertNotIn("never-echo-this", json.dumps(failed))

    def test_findings_are_filed_as_the_linear_app_never_a_personal_key(self):
        result = credentials_spend.tick(self.state, self.release, run=self.run_check(), now=NOW, home=self.home,
                                        linear_token=lambda state: "app-access" if state == self.state else None)
        [(args, kwargs)] = self.calls
        self.assertIn("--file-linear", args)
        self.assertEqual(kwargs["env"]["LINEAR_ACCESS_TOKEN"], "app-access")
        self.assertNotIn("LINEAR_API_KEY", kwargs["env"])
        self.assertEqual(result["filing"], "linear-app")

    def test_a_failing_token_read_still_runs_the_check_without_filing(self):
        def broken(_state):
            raise RuntimeError("mint")
        result = credentials_spend.tick(self.state, self.release, run=self.run_check(), now=NOW, home=self.home,
                                        linear_token=broken)
        self.assertEqual((result["status"], result["filing"]), ("ok", "unavailable"))
        self.assertNotIn("--file-linear", self.calls[0][0])

    def test_failure_keeps_only_the_error_class_and_retries_sooner(self):
        result = credentials_spend.tick(self.state, self.release, run=self.run_check(returncode=1), now=NOW,
                                        home=self.home)
        self.assertEqual(result, {"status": "failed", "error": "RuntimeError", "at": result["at"]})
        state = json.loads((self.state / credentials_spend.STATE_FILE).read_text())
        self.assertEqual(state["nextAttemptAt"], NOW + credentials_spend.RETRY_S)
        bad = credentials_spend.tick(self.state, self.release, run=self.run_check(stdout="{}"),
                                     now=NOW + credentials_spend.RETRY_S, home=self.home)
        self.assertEqual(bad["error"], "ValueError")

    def test_missing_script_and_selftest_never_run(self):
        (self.release / credentials_spend.SCRIPT).unlink()
        self.assertEqual(credentials_spend.tick(self.state, self.release, run=self.run_check(), now=NOW,
                                                home=self.home)["status"], "script-missing")
        with patch.dict(credentials_spend.os.environ, {"LANES_SELFTEST": "1"}):
            self.assertEqual(credentials_spend.tick(self.state, self.release, run=self.run_check(), now=NOW,
                                                    home=self.home)["status"], "selftest-skipped")
        self.assertEqual(self.calls, [])


FAKE_SECRET = "zz-fake-secret-value-0123456789"


class SecretHygieneTest(unittest.TestCase):
    """Deliberate-red guards: a secret-named env value must never reach captured output."""

    def test_module_environment_is_scrubbed_of_secret_names(self):
        self.assertEqual([k for k in os.environ if redact_mod.SECRET_NAME.search(k)], [])

    def test_redact_replaces_secret_named_values_only(self):
        env = {"LINEAR_ACCESS_TOKEN": FAKE_SECRET, "DOPPLER_TOKEN": "dp.st.abcdef123", "PATH": "/usr/bin/local-bin"}
        out = redact_mod.redact(f"a {FAKE_SECRET} b dp.st.abcdef123 c /usr/bin/local-bin", env)
        self.assertNotIn(FAKE_SECRET, out)
        self.assertNotIn("dp.st.abcdef123", out)
        self.assertIn("/usr/bin/local-bin", out)
        self.assertIn("[REDACTED:LINEAR_ACCESS_TOKEN]", out)

    def test_child_output_echoing_a_secret_env_value_never_survives_the_job_runner(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        state, release = Path(tmp.name) / "state", Path(tmp.name) / "release"
        (release / "scripts").mkdir(parents=True)
        state.mkdir()
        (release / credentials_spend.SCRIPT).write_text("")
        captured = {}

        def run(args, **kw):
            captured["env"] = kw["env"]
            # A hostile/buggy child that dumps its environment to stdout and stderr.
            dump = json.dumps({"findings": [], "env": kw["env"].get("LINEAR_ACCESS_TOKEN")})
            captured["done"] = SimpleNamespace(returncode=0, stdout=dump, stderr=dump)
            return captured["done"]

        with patch.dict(os.environ, {"LINEAR_API_KEY": FAKE_SECRET}):
            # The release self-test runs this file with LANES_SELFTEST set, where tick() returns
            # "selftest-skipped" before running the job (merge group 40193646918, 12:42Z).
            os.environ.pop("LANES_SELFTEST", None)
            os.environ.pop("LANES_EXECUTION_BACKEND", None)
            result = credentials_spend.tick(state, release, run=run, now=NOW,
                                            home=Path(tmp.name), linear_token=lambda _s: FAKE_SECRET)
        self.assertEqual(result["status"], "ok")
        self.assertEqual(captured["env"]["LINEAR_ACCESS_TOKEN"], FAKE_SECRET)  # the child did get it
        for path in state.rglob("*"):
            if path.is_file():
                self.assertNotIn(FAKE_SECRET, path.read_text(), f"{path.name} leaked a secret-named value")
        self.assertNotIn(FAKE_SECRET, json.dumps(result))
        # Captured child output is redacted before anything can log or raise it.
        self.assertNotIn(FAKE_SECRET, captured["done"].stdout)
        self.assertNotIn(FAKE_SECRET, captured["done"].stderr)


if __name__ == "__main__":
    unittest.main()
