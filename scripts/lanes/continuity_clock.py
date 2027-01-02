"""Drive cadence-bound GitHub workflows from Gem's lanes tick (JOV-6909).

GitHub delivered this repository's sub-daily crons only about every 6 h
(2026-10-10..12 median gap 311-452 min for */5, */10, */15 and hourly), so a
workflow whose purpose depends on its cadence needs a clock that actually fires.
The lanes tick is that clock; older workflows can also have a GitHub cron backstop.

The clock fires `repository_dispatch` (the Jovie Bot installation token has
contents:write but not actions:write, so `workflow_dispatch` returned 403).
The dispatched workflow owns the work. This adapter records dispatch
requests, never check-ins or successful observations.
"""
from __future__ import annotations

import fcntl
import json
import math
import os
from dataclasses import dataclass
from pathlib import Path
import subprocess
import time
from datetime import datetime

SCHEMA = "jovie-continuity-clock/v1"
REPO = "repos/JovieInc/Jovie"
DISPATCHES = REPO + "/dispatches"
UNCERTAIN_S = 900
# The tick runs about every 5 min and records time after dispatch work, so a
# deadline met a few seconds late must not slip a whole tick.
SLACK_S = 60
ACTIVE = frozenset({"queued", "in_progress", "requested", "waiting", "pending"})
# Every clocked job times out within 20 min. An "active" run older than this is a
# GitHub ghost (sentry-autofix-recurrence run 37655501164 sat "queued" from
# 2026-10-07, uncancellable), and must not block its clock forever.
GHOST_ACTIVE_S = 6 * 3600
CLOCK_EVENTS = frozenset({"schedule", "workflow_dispatch", "repository_dispatch"})


@dataclass(frozen=True)
class Clock:
    name: str
    workflow: str
    event_type: str
    interval_s: int
    state_file: str
    # Other triggers whose runs also count as a fresh invocation.
    extra_events: frozenset = frozenset()
    # False: the workflow has no GitHub cron backstop (JOV-INV-042), so this clock is its only
    # trigger and an empty run history means it has never run and is due, not unobservable.
    github_cron: bool = True
    # Triggers whose runs neither count as a fresh invocation nor make the page
    # invalid: the workflow also runs on them, but they do not do the clocked work.
    ignored_events: frozenset = frozenset()
    # A mixed-trigger workflow can scope both recent and active runs to its clock.
    run_event: str = ""

    @property
    def endpoint(self) -> str:
        return f"{REPO}/actions/workflows/{self.workflow}"


CLOCKS = (
    # Vercel spend pauses and outages on Jovie and Summer (production-continuity.yml).
    Clock("continuity", "production-continuity.yml", "clock_production_continuity", 1800,
          "continuity-clock.json", ignored_events=frozenset({"workflow_run"}),
          run_event="repository_dispatch"),
    # Queue-head dwell can expire without a CI or Main Health verdict.
    Clock("mainRedEject", "main-red-eject.yml", "clock_main_red_eject", 300,
          "main-red-eject-clock.json", github_cron=False,
          run_event="repository_dispatch"),
    # An offline self-hosted runner emits no event; the queued heartbeat is the signal.
    Clock("runnerHeartbeat", "runner-heartbeat.yml", "clock_runner_heartbeat", 600,
          "runner-heartbeat-clock.json", frozenset({"push"}), github_cron=False),
    # The hosted observer of that heartbeat.
    Clock("runnerHealth", "runner-health-monitor.yml", "clock_runner_health_monitor", 600,
          "runner-health-clock.json", github_cron=False),
    # Runaway production event volume (cost) can start with no deploy.
    Clock("costAnomaly", "cost-anomaly-gate.yml", "clock_cost_anomaly_gate", 900,
          "cost-anomaly-clock.json"),
    # Evaluate registered Sentry validation observations against the verified production artifact.
    Clock("sentryRecurrence", "sentry-autofix-recurrence.yml", "clock_sentry_autofix_recurrence", 3600,
          "sentry-recurrence-clock.json"),
    # Weekly archive-then-delete of stale remote branches (7,752 on 2026-10-20). A clock event
    # applies unless client_payload.apply is false; the bot token cannot send workflow_dispatch.
    Clock("staleBranchSweep", "stale-branch-sweep.yml", "clock_stale_branch_sweep", 7 * 86400,
          "stale-branch-sweep-clock.json", github_cron=False),
    # Daily deep evidence on main HEAD (waste audit 2026-10-29): these ran on every main
    # push and were mostly cancelled or always red. One run a day is the same evidence.
    # Historical push runs stay visible in GitHub's recent page after the trigger moves
    # to repository_dispatch; ignore them so they neither refresh nor invalidate cadence.
    Clock("nightlyTests", "nightly-tests.yml", "clock_nightly_tests", 86400,
          "nightly-tests-clock.json", github_cron=False,
          ignored_events=frozenset({"push"})),
    Clock("e2eFullMatrix", "e2e-full-matrix.yml", "clock_e2e_full_matrix", 86400,
          "e2e-full-matrix-clock.json", github_cron=False,
          ignored_events=frozenset({"push"})),
    Clock("testCoverageAudit", "test-coverage-audit.yml", "clock_test_coverage_audit", 86400,
          "test-coverage-audit-clock.json", github_cron=False,
          ignored_events=frozenset({"push"})),
    # Dependabot advisories reach no workflow event; the loop files/closes Linear work and
    # fails its ratchet step when an advisory ages past its SLA. Clock is its only backstop.
    Clock("securityAdvisory", "security-advisory-loop.yml", "clock_security_advisory_loop", 4 * 3600,
          "security-advisory-clock.json", frozenset({"push"}), github_cron=False),
    # Hourly stateless probe of Summer's fast chat path through production (P0 2026-10-25).
    Clock("summerCanary", "ovie-summer-canary.yml", "clock_summer_canary", 3600,
          "summer-canary-clock.json", github_cron=False),
    # Manual synthetic suites must not reset the daily clock (JOV-16969).
    Clock("dogfoodTruth", "synthetic-monitoring.yml", "clock_dogfood_truth", 86400,
          "dogfood-truth-clock.json", github_cron=False, run_event="repository_dispatch"),
    # Weekly re-measure of the published jov.ie vs Linktree claims; flags any that stopped being true.
    Clock("vsLinktreeClaims", "vs-linktree-claims.yml", "clock_vs_linktree_claims", 7 * 86400,
          "vs-linktree-claims-clock.json", github_cron=False),
    # Production golden-path certification freshness (JOV-9822): consumers need all eight
    # surfaces green on the served SHA within 24 h. Promotions certify on workflow_run; this
    # 12 h clock covers quiet days. workflow_run runs are mostly neutral, so they never count.
    Clock("prodGoldenPathCert", "postdeploy-probes.yml", "clock_prod_golden_path_cert", 12 * 3600,
          "prod-golden-path-cert-clock.json", github_cron=False,
          ignored_events=frozenset({"workflow_run"})),
    # A missed Source Validation wake must recover even if no fresh PR event arrives.
    Clock("autoReadyGreenDrafts", "auto-ready-agent-drafts.yml", "clock_auto_ready_green_drafts",
          20 * 60, "auto-ready-green-drafts-clock.json", github_cron=False,
          run_event="repository_dispatch"),
    # Release flags expire by date (JOV-17470); no event fires when one passes. Daily removal PRs
    # for stale or expired flags, and one repair job when a removal cannot land.
    Clock("releaseFlagSweep", "release-flag-sweep.yml", "clock_release_flag_sweep", 86400,
          "release-flag-sweep-clock.json", github_cron=False),
    # Hourly Vercel budget forecast and runtime-log signatures (2026-10-29 pause went unwarned ~1 h).
    Clock("spendGuard", "spend-guard.yml", "clock_spend_guard", 3600,
          "spend-guard-clock.json", github_cron=False),
)
CONTINUITY = CLOCKS[0]


def api(run, args):
    result = run(["gh", "api", *args], capture_output=True, text=True, timeout=10)
    if result.returncode:
        # API output can contain credentials or private infrastructure details.
        raise RuntimeError("continuity-api-failed")
    return result.stdout


def observe(run, now: float, clock: Clock = CONTINUITY) -> dict:
    runs = clock.endpoint + "/runs?branch=main"
    if clock.run_event:
        runs += f"&event={clock.run_event}"
    data = json.loads(api(run, [runs + "&per_page=30"]))
    rows = data.get("workflow_runs")
    if isinstance(rows, list) and not rows and not clock.github_cron and data.get("total_count") == 0:
        return {"status": "overdue", "runId": None, "ageSeconds": None, "neverRun": True}
    if isinstance(rows, list) and clock.ignored_events:
        rows = [row for row in rows
                if not (isinstance(row, dict) and row.get("event") in clock.ignored_events)]
        if not rows and not clock.github_cron:
            # Only ignored triggers in the recent page: no clocked run is visible, so it is due.
            return {"status": "overdue", "runId": None, "ageSeconds": None}
    if not isinstance(rows, list) or not rows:
        raise ValueError("workflow-runs-unobservable")
    observations = []
    for row in rows:
        if (not isinstance(row, dict) or not isinstance(row.get("id"), int)
                or row.get("head_branch") != "main"
                or row.get("event") not in CLOCK_EVENTS | clock.extra_events
                or row.get("status") not in ACTIVE | {"completed"}):
            raise ValueError("workflow-run-invalid")
        created = datetime.fromisoformat(row["created_at"].replace("Z", "+00:00"))
        if created.tzinfo is None or created.timestamp() > now + 60:
            raise ValueError("workflow-run-clock-invalid")
        observations.append((created.timestamp(), row))
    active = next((row for at, row in observations
                   if row["status"] in ACTIVE and now-at < GHOST_ACTIVE_S), None)
    if active:
        return {"status": "active", "runId": active["id"]}
    at, latest = max(observations, key=lambda item: item[0])
    due = now-at >= clock.interval_s - SLACK_S
    if due:
        # A long-running invocation can fall outside the recent window. Check it
        # separately before dispatch; the workflow concurrency group handles the
        # final race with a new native schedule invocation.
        running = json.loads(api(run, [runs + "&status=in_progress&per_page=1"]))
        if not isinstance(running.get("workflow_runs"), list):
            raise ValueError("active-runs-unobservable")
        if running["workflow_runs"]:
            return {"status": "active"}
    return {"status": "overdue" if due else "current",
            "runId": latest["id"], "ageSeconds": max(0, int(now-at))}


def save(path: Path, state: dict) -> None:
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(state, sort_keys=True))
    os.replace(temporary, path)


def tick_one(state_dir: Path, clock: Clock, run, now: float) -> dict:
    path = state_dir / clock.state_file
    with path.with_suffix(".lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return {"status": "busy"}
        try:
            state = json.loads(path.read_text()) if path.exists() else {"schema": SCHEMA, "nextAttemptAt": 0}
            next_at = state["nextAttemptAt"]
            if (state["schema"] != SCHEMA or type(next_at) not in (int, float)
                    or not math.isfinite(next_at) or next_at < 0
                    or next_at > now + max(UNCERTAIN_S, clock.interval_s)):
                raise ValueError("invalid-clock-state")
        except (OSError, ValueError, TypeError, KeyError):
            # Never reset an unreadable dispatch budget to zero.
            return {"status": "state-unobservable"}
        if now < next_at - SLACK_S:
            return {"status": "cooldown", "nextAttemptAt": next_at, "lastResult": state.get("lastResult")}
        # Persist before any network call: crashes cannot create a minute retry storm.
        state.update(nextAttemptAt=now + clock.interval_s, checkedAt=now)
        save(path, state)
        try:
            result = observe(run, now, clock)
        except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError, AttributeError, RuntimeError) as error:
            # JOV-12812: a failed observation (gh api error, quota, malformed page) used to
            # consume the whole interval -- the hourly summerCanary ran 2h apart on
            # 2026-11-16 because its 03:38 tick failed here and the next attempt was
            # 04:38. Retry after the same short window an uncertain dispatch gets, but
            # never longer than the clock's own interval (a 5-minute clock keeps its
            # cadence). The error class is the only safe detail: api() scrubs output that
            # can carry credentials.
            result = {"status": "failed", "error": type(error).__name__}
            state["nextAttemptAt"] = now + min(UNCERTAIN_S, clock.interval_s)
        if result["status"] == "overdue":
            state.update(nextAttemptAt=now + UNCERTAIN_S,
                         lastResult={"status": "dispatch-uncertain", "requestedAt": now})
            save(path, state)
            try:
                api(run, ["--method", "POST", DISPATCHES, "-f", f"event_type={clock.event_type}"])
                result = {**result, "status": "dispatch-requested", "requestedAt": now}
                state["nextAttemptAt"] = now + clock.interval_s
            except (OSError, subprocess.SubprocessError, RuntimeError) as error:
                result = {**result, "status": "dispatch-uncertain", "error": type(error).__name__}
        elif (
            result.get("status") == "current"
            and isinstance(result.get("ageSeconds"), int)
            and 0 <= result["ageSeconds"] < clock.interval_s
        ):
            # Wake when this run becomes due. Sleeping a full interval from
            # this tick ignores a heartbeat that landed between ticks (a push
            # on security-advisory-loop). The next dispatch then lands almost
            # two intervals after that heartbeat and trips maxSilenceMinutes
            # (JOV-9993: 314m silent against a 300m budget on a 4h clock).
            state["nextAttemptAt"] = now + (clock.interval_s - result["ageSeconds"])
        state["lastResult"] = result
        save(path, state)
        return result


def tick(state_dir: Path, hostname: str, run=subprocess.run, now: float | None = None,
         clocks: tuple = CLOCKS) -> dict:
    """The continuity result, with every other clock's result under `clocks`."""
    if hostname != "gem":
        return {"status": "not-owner", "owner": "gem"}
    now = time.time() if now is None else now
    state_dir.mkdir(parents=True, exist_ok=True)
    results = {}
    for clock in clocks:
        try:
            results[clock.name] = tick_one(state_dir, clock, run, now)
        except OSError as error:  # one clock's lock or state file never stops the others
            results[clock.name] = {"status": "failed", "error": type(error).__name__}
    result = dict(results.pop(CONTINUITY.name, {"status": "not-configured"}))
    if results:
        result["clocks"] = results
    return result
