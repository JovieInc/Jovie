#!/usr/bin/env python3

from __future__ import annotations

import argparse
import contextlib
import hashlib
import importlib.util
import io
import json
import os
import pathlib
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import unittest
from unittest import mock


ROOT = pathlib.Path(__file__).resolve().parents[3]
GATE = ROOT / "scripts/fleet-gate/gem-priority-gate.py"
# Historical stub printed by the __main__ except block before JOV-5067.
# Auto-Enroll jq fail-closed on this shape: missing observedAt, signals,
# isolatedPromotionAdmission, and promotionMode.
LEGACY_FLEET_GATE_STUB = {
    "schema": "jovie-fleet-gate/v1",
    "state": "RED",
    "workAdmission": {"allowed": False},
    "promotionAdmission": {"allowed": False},
    "deploymentAdmission": {"allowed": False},
}
SPEC = importlib.util.spec_from_file_location("gem_priority_gate", GATE)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"could not load {GATE}")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)

FIXTURE_SPEC = importlib.util.spec_from_file_location(
    "gem_gate_fixtures", pathlib.Path(__file__).with_name("gem_gate_fixtures.py")
)
if FIXTURE_SPEC is None or FIXTURE_SPEC.loader is None:
    raise RuntimeError("could not load Gem gate fixtures")
FIXTURES = importlib.util.module_from_spec(FIXTURE_SPEC)
FIXTURE_SPEC.loader.exec_module(FIXTURES)


def setUpModule() -> None:
    # observe_main polls while Main Release Ready is missing or pending.
    # Existing fixtures are one-shot reads; a positive budget would sleep.
    os.environ["FLEET_GATE_RELEASE_READY_POLL_SECONDS"] = "0"


class FakeResponse:
    def __init__(self, url: str, payload: dict[str, object], status: int = 200):
        self._url = url
        self._payload = payload
        self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def geturl(self) -> str:
        return self._url

    def read(self) -> bytes:
        return json.dumps(self._payload).encode("utf-8")


def urlopen_router(payloads: dict[str, object]):
    def _open(url: str, timeout: float = 0):
        for suffix, payload in payloads.items():
            if url.endswith(suffix):
                if isinstance(payload, Exception):
                    raise payload
                return FakeResponse(url, payload)
        if url.endswith("/api/health/db"):
            raise MODULE.urllib.error.URLError("database fixture unavailable")
        raise AssertionError(f"unexpected urlopen target: {url}")

    return _open


class MainReleaseReadySelectionTests(unittest.TestCase):
    def test_ignores_newer_skipped_check_when_a_success_exists(self):
        latest = MODULE.select_main_release_ready(
            [
                {
                    "conclusion": "skipped",
                    "started_at": "2026-08-17T19:46:00Z",
                    "completed_at": "2026-08-17T19:46:00Z",
                },
                {
                    "conclusion": "success",
                    "started_at": "2026-08-17T19:45:12Z",
                    "completed_at": "2026-08-17T19:45:16Z",
                },
            ]
        )
        self.assertEqual(latest["conclusion"], "success")

    def test_prefers_in_progress_over_stale_success(self):
        latest = MODULE.select_main_release_ready(
            [
                {
                    "conclusion": "success",
                    "started_at": "2026-08-17T19:40:00Z",
                    "completed_at": "2026-08-17T19:40:10Z",
                },
                {
                    "conclusion": None,
                    "status": "in_progress",
                    "started_at": "2026-08-17T19:47:00Z",
                },
            ]
        )
        self.assertEqual(latest.get("status"), "in_progress")

    def test_all_skipped_falls_back_to_latest_skip(self):
        latest = MODULE.select_main_release_ready(
            [
                {
                    "conclusion": "skipped",
                    "started_at": "2026-08-17T19:40:00Z",
                },
                {
                    "conclusion": "skipped",
                    "started_at": "2026-08-17T19:41:00Z",
                },
            ]
        )
        self.assertEqual(latest["started_at"], "2026-08-17T19:41:00Z")

    def test_observe_main_treats_all_skipped_release_gate_as_unknown_not_red(self):
        """A merge_group/cancelled attempt leaves only skipped source-gate
        check-runs. That is no verdict: promotion freezes on unknown, but the
        fleet must not flip to main-not-green / draft-only on it."""

        def github_response(_repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {"state": "pending"}
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {
                    "check_runs": [
                        {
                            "name": "Main Release Ready",
                            "status": "completed",
                            "conclusion": "skipped",
                            "started_at": "2026-09-02T18:34:00Z",
                            "completed_at": "2026-09-02T18:34:01Z",
                        }
                    ]
                }
            if endpoint.startswith("actions/runs?"):
                return {"workflow_runs": []}
            if endpoint.startswith("actions/artifacts?"):
                return {"artifacts": []}
            if endpoint.startswith("actions/workflows/ci.yml/runs?"):
                return {"workflow_runs": []}
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        with mock.patch.object(MODULE, "gh_json", side_effect=github_response):
            observed = MODULE.observe_main("JovieInc/Jovie")

        # JOV-8000 follow-up 27: with no real ancestor attempt either, main
        # stays unknown (fail closed) — the fallback finds nothing.
        self.assertEqual(observed["status"], "unknown")
        self.assertEqual(observed["sha"], MAIN_SHA)
        self.assertEqual(observed["sourceGate"]["conclusion"], "skipped")
        self.assertIn("no completed real attempt", observed["error"])

    def test_observe_main_falls_back_to_recent_real_release_attempt(self):
        """JOV-8000 follow-up 27: the queue-merge window. A merge-group run
        lands the tip; its Main Release Ready is skipped by design (the job's
        if binds to event=push); the direct push CI started minutes ago. The
        exact tip carries only skipped attempts, so observe_main falls back to
        the newest REAL attempt within the freshness bound (an ancestor's
        push-CI gate) — green via the ancestor, named, fail-closed when the
        bound has no real attempt (the test above)."""

        def github_response(_repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {"state": "pending"}
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {
                    "check_runs": [
                        {
                            "name": "Main Release Ready",
                            "status": "completed",
                            "conclusion": "skipped",
                            "started_at": "2026-10-10T02:46:00Z",
                            "completed_at": "2026-10-10T02:46:01Z",
                        }
                    ]
                }
            if endpoint.startswith("actions/runs?"):
                return {"workflow_runs": []}
            if endpoint.startswith("actions/artifacts?"):
                return {"artifacts": []}
            if endpoint.startswith("actions/workflows/ci.yml/runs?"):
                return {
                    "workflow_runs": [
                        {
                            "id": 424242,
                            "head_sha": "b" * 40,
                            "created_at": "2026-10-10T02:11:50Z",
                        }
                    ]
                }
            if endpoint == "actions/runs/424242/jobs?per_page=100":
                return {
                    "jobs": [
                        {
                            "name": "Main Release Ready",
                            "status": "completed",
                            "conclusion": "success",
                            "started_at": "2026-10-10T02:25:00Z",
                            "completed_at": "2026-10-10T02:26:00Z",
                            "html_url": "https://example.test/job/424242",
                        }
                    ]
                }
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        now = MODULE.datetime(2026, 10, 10, 2, 50, tzinfo=MODULE.UTC)
        with mock.patch.object(MODULE, "gh_json", side_effect=github_response):
            with mock.patch.object(MODULE, "utc_now", return_value=now):
                observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "green")
        self.assertEqual(observed["reason"], "required-checks-green-ancestor-fallback")
        self.assertEqual(
            observed["sourceGate"]["source"], "ancestor-ci-workflow-job"
        )
        self.assertEqual(observed["sourceGate"]["ancestorSha"], "b" * 40)
        self.assertIn("fell back to the newest real Main Release Ready attempt", observed["error"])

    def test_observe_main_falls_back_when_exact_gate_is_pending_not_skipped(self):
        """JOV-8000 follow-up 28 — the 38019846033 shape: minutes after a queue
        merge (and minutes after the follow-up-27 fix itself landed), the tip's
        direct push CI has STARTED — its Main Release Ready is PENDING, not
        skipped. The follow-up-27 fallback only fired for the skipped shape and
        the gate bound main-unknown through the pending window. The unified
        fallback fires for pending/missing/no-verdict too: a fresh real
        ancestor SUCCESS grades main green (named, with the ancestor sha)."""

        def github_response(_repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {"state": "pending"}
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {
                    "check_runs": [
                        {
                            "name": "Main Release Ready",
                            "status": "in_progress",
                            "conclusion": None,
                            "started_at": "2026-10-10T03:14:20Z",
                        }
                    ]
                }
            if endpoint.startswith("actions/runs?"):
                return {"workflow_runs": []}
            if endpoint.startswith("actions/artifacts?"):
                return {"artifacts": []}
            if endpoint.startswith("actions/workflows/ci.yml/runs?"):
                return {
                    "workflow_runs": [
                        {
                            "id": 424244,
                            "head_sha": "c" * 40,
                            "created_at": "2026-10-10T02:45:58Z",
                        }
                    ]
                }
            if endpoint == "actions/runs/424244/jobs?per_page=100":
                return {
                    "jobs": [
                        {
                            "name": "Main Release Ready",
                            "status": "completed",
                            "conclusion": "success",
                            "started_at": "2026-10-10T02:53:00Z",
                            "completed_at": "2026-10-10T02:54:00Z",
                            "html_url": "https://example.test/job/424244",
                        }
                    ]
                }
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        now = MODULE.datetime(2026, 10, 10, 3, 15, tzinfo=MODULE.UTC)
        with mock.patch.object(MODULE, "gh_json", side_effect=github_response):
            with mock.patch.object(MODULE, "utc_now", return_value=now):
                observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "green")
        self.assertEqual(observed["reason"], "required-checks-green-ancestor-fallback")
        self.assertEqual(
            observed["sourceGate"]["source"], "ancestor-ci-workflow-job"
        )
        self.assertEqual(observed["sourceGate"]["ancestorSha"], "c" * 40)
        self.assertIn("fell back to the newest real Main Release Ready attempt", observed["error"])

    def test_observe_main_uses_recent_ci_before_exact_gate_materializes(self):
        """JOV-8148: no check/job exists yet on the newly merged main head."""
        now = MODULE.datetime(2026, 10, 22, 14, 18, tzinfo=MODULE.UTC)
        for case, expected in (
            ("success", "green"),
            ("failure", "red"),
            ("timed_out", "red"),
            ("skipped", "unknown"),
            ("missing", "unknown"),
            ("stale", "unknown"),
            ("offline", "unknown"),
        ):
            with self.subTest(case=case):
                exact_response = _main_fixture([], combined_state="pending")

                def github_response(repo: str, endpoint: str):
                    if endpoint.startswith("actions/workflows/ci.yml/runs?"):
                        if case == "offline":
                            raise OSError("GitHub observation unavailable")
                        return {"workflow_runs": [] if case == "missing" else [{
                            "id": 424245,
                            "head_sha": "b" * 40,
                            "created_at": "2026-10-22T10:00:00Z"
                            if case == "stale" else "2026-10-22T13:55:21Z",
                        }]}
                    if endpoint == "actions/runs/424245/jobs?per_page=100":
                        self.assertNotEqual(case, "stale")
                        return {"jobs": [{
                            "name": "Main Release Ready",
                            "status": "completed",
                            "conclusion": case,
                            "started_at": "2026-10-22T13:56:00Z",
                            "completed_at": "2026-10-22T13:56:38Z",
                        }]}
                    return exact_response(repo, endpoint)

                with (
                    mock.patch.object(MODULE, "gh_json", side_effect=github_response) as github,
                    mock.patch.object(MODULE, "utc_now", return_value=now),
                ):
                    observed = MODULE.observe_main("JovieInc/Jovie")

                self.assertEqual(observed["status"], expected)
                self.assertEqual(observed["sha"], MAIN_SHA)
                github.assert_any_call(
                    "JovieInc/Jovie",
                    "actions/workflows/ci.yml/runs?branch=main&event=push&per_page=10",
                )
                self.assertEqual(observed["requiredChecks"][0]["verdict"], "missing")
                if expected in {"green", "red"}:
                    self.assertEqual(observed["sourceGate"]["ancestorSha"], "b" * 40)
                    self.assertEqual(observed["sourceGate"]["source"], "ancestor-ci-workflow-job")
                else:
                    self.assertEqual(observed["reason"], "required-check-missing")
                    self.assertIn("no completed real attempt", observed["error"])

    def test_observe_main_ancestor_fallback_fails_closed_when_bound_exceeded(self):
        """No real attempt within the freshness bound: main stays unknown."""

        def github_response(_repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {"state": "pending"}
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {
                    "check_runs": [
                        {
                            "name": "Main Release Ready",
                            "status": "completed",
                            "conclusion": "skipped",
                        }
                    ]
                }
            if endpoint.startswith("actions/runs?"):
                return {"workflow_runs": []}
            if endpoint.startswith("actions/artifacts?"):
                return {"artifacts": []}
            if endpoint.startswith("actions/workflows/ci.yml/runs?"):
                return {
                    "workflow_runs": [
                        {
                            "id": 424243,
                            "head_sha": "b" * 40,
                            "created_at": "2026-10-10T00:00:00Z",
                        }
                    ]
                }
            if endpoint == "actions/runs/424243/jobs?per_page=100":
                return {
                    "jobs": [
                        {
                            "name": "Main Release Ready",
                            "status": "completed",
                            "conclusion": "success",
                        }
                    ]
                }
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        # 4h later: the only real attempt is older than the 3h bound.
        now = MODULE.datetime(2026, 10, 10, 4, 0, tzinfo=MODULE.UTC)
        with mock.patch.object(MODULE, "gh_json", side_effect=github_response):
            with mock.patch.object(MODULE, "utc_now", return_value=now):
                observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "unknown")
        self.assertIn("no completed real attempt", observed["error"])

    def test_observe_main_failure_is_still_red(self):
        def github_response(_repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {"state": "failure"}
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {
                    "check_runs": [
                        {
                            "name": "Main Release Ready",
                            "status": "completed",
                            "conclusion": "failure",
                            "started_at": "2026-09-02T18:34:00Z",
                            "completed_at": "2026-09-02T18:34:01Z",
                        }
                    ]
                }
            if endpoint.startswith("actions/artifacts?"):
                return {"artifacts": []}
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        with mock.patch.object(MODULE, "gh_json", side_effect=github_response):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "red")
        self.assertEqual(observed["reason"], "required-check-failed")
        self.assertEqual(observed["failedChecks"], ["Main Release Ready"])
        self.assertNotIn("error", observed)

    def test_observe_main_preserves_exact_sha_when_release_gate_is_missing(self):
        with mock.patch.object(
            MODULE, "gh_json", side_effect=_main_fixture([], combined_state="success")
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "unknown")
        self.assertEqual(observed["sha"], MAIN_SHA)
        self.assertEqual(observed["reason"], "required-check-missing")
        self.assertIn("no completed real attempt", observed["error"])

    def test_observe_main_retries_transient_502_then_reads_release_ready(self):
        """JOV-8338: a fast GitHub 502 on the release-ready read is retried.

        Wave 39794210914 failed closed at main:unknown. A later successful
        read must be allowed to grade the check. Backoff stays bounded.
        """
        calls = {"check_runs": 0}
        check_endpoints: list[str] = []

        def run(command, **_kwargs):
            endpoint = command[-1]
            if endpoint.endswith("/branches/main"):
                body = {"commit": {"sha": MAIN_SHA}}
            elif endpoint.endswith(f"/commits/{MAIN_SHA}/status"):
                body = {"state": "success"}
            elif f"/commits/{MAIN_SHA}/check-runs?" in endpoint:
                calls["check_runs"] += 1
                check_endpoints.append(endpoint)
                if calls["check_runs"] == 1:
                    return _gh_completed(
                        command,
                        'HTTP/2.0 502 Bad Gateway\r\n\r\n{"message":"Server Error"}\n',
                        "gh: HTTP 502\n",
                        1,
                    )
                body = {
                    "total_count": 1,
                    "check_runs": [
                        {
                            "name": "Main Release Ready",
                            "status": "completed",
                            "conclusion": "success",
                            "started_at": "2026-10-22T14:10:00Z",
                            "completed_at": "2026-10-22T14:12:00Z",
                        }
                    ],
                }
            elif endpoint.startswith("repos/JovieInc/Jovie/actions/artifacts?"):
                body = {"artifacts": []}
            else:
                raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")
            return _gh_completed(
                command,
                f"HTTP/2.0 200 OK\r\n\r\n{json.dumps(body)}\n",
            )

        with (
            mock.patch.dict(
                os.environ,
                {
                    "FLEET_GATE_HTTP_CACHE": "off",
                    "FLEET_GATE_RELEASE_READY_POLL_SECONDS": "0",
                },
            ),
            mock.patch.object(MODULE.subprocess, "run", side_effect=run),
            mock.patch.object(MODULE.time, "sleep") as sleep,
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "green")
        self.assertEqual(observed["sha"], MAIN_SHA)
        self.assertEqual(observed["sourceGate"]["conclusion"], "success")
        self.assertNotIn("Main Release Ready check is missing", observed.get("error", ""))
        # Unfiltered page 502, its retry, then the name-filtered read.
        self.assertEqual(calls["check_runs"], 3)
        self.assertTrue(
            any(
                "check_name=Main%20Release%20Ready" in endpoint and "filter=all" in endpoint
                for endpoint in check_endpoints
            )
        )
        sleep.assert_called_once_with(1)

    def test_observe_main_fail_closed_after_transient_budget_is_not_a_missing_check(self):
        def always_502(command, **_kwargs):
            return _gh_completed(
                command,
                "HTTP/2.0 502 Bad Gateway\r\n\r\n{}\n",
                "gh: HTTP 502\n",
                1,
            )

        with (
            mock.patch.dict(
                os.environ,
                {
                    "FLEET_GATE_HTTP_CACHE": "off",
                    "FLEET_GATE_RELEASE_READY_POLL_SECONDS": "0",
                },
            ),
            mock.patch.object(MODULE.subprocess, "run", side_effect=always_502) as run,
            mock.patch.object(MODULE.time, "sleep") as sleep,
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "unknown")
        self.assertEqual(observed["sha"], MODULE.UNKNOWN_MAIN_SHA)
        self.assertIn("github-observation-failed", observed["error"])
        self.assertNotIn("Main Release Ready check is missing", observed["error"])
        self.assertEqual(run.call_count, MODULE.GH_TRANSIENT_OBSERVATION_ATTEMPTS)
        self.assertEqual(
            [call.args[0] for call in sleep.call_args_list],
            [1, 2],
        )

    def test_observe_main_missing_check_fails_closed_without_retry(self):
        """A completed read with no Main Release Ready check is not a 502.

        The 5xx retry must not run. With the poll budget forced to 0, a
        still-absent check fails closed on that read. The bounded wait is
        covered by the poll tests.
        """

        calls: list[str] = []

        def run(command, **_kwargs):
            endpoint = command[-1]
            calls.append(endpoint)
            if endpoint.endswith("/branches/main"):
                body = {"commit": {"sha": MAIN_SHA}}
            elif endpoint.endswith(f"/commits/{MAIN_SHA}/status"):
                body = {"state": "success"}
            elif f"/commits/{MAIN_SHA}/check-runs?" in endpoint:
                body = {"total_count": 0, "check_runs": []}
            elif "/actions/runs?" in endpoint:
                body = {"total_count": 0, "workflow_runs": []}
            elif endpoint.startswith("repos/JovieInc/Jovie/actions/artifacts?"):
                body = {"artifacts": []}
            elif "/actions/workflows/ci.yml/runs?" in endpoint:
                body = {"total_count": 0, "workflow_runs": []}
            else:
                raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")
            return _gh_completed(
                command,
                f"HTTP/2.0 200 OK\r\n\r\n{json.dumps(body)}\n",
            )

        with (
            mock.patch.dict(
                os.environ,
                {
                    "FLEET_GATE_HTTP_CACHE": "off",
                    "FLEET_GATE_RELEASE_READY_POLL_SECONDS": "0",
                },
            ),
            mock.patch.object(MODULE.subprocess, "run", side_effect=run),
            mock.patch.object(MODULE.time, "sleep") as sleep,
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "unknown")
        self.assertEqual(observed["sha"], MAIN_SHA)
        self.assertEqual(observed["reason"], "required-check-missing")
        self.assertIn("no completed real attempt", observed["error"])
        self.assertIn("unresolved: missing", observed["error"])
        sleep.assert_not_called()
        # Absent checks stay on the unresolved path: marker plus ancestor
        # history, with no 5xx retry. Empty history still fails closed.
        self.assertEqual(
            [endpoint.split("repos/JovieInc/Jovie/", 1)[-1] for endpoint in calls],
            [
                "branches/main",
                f"commits/{MAIN_SHA}/status",
                f"commits/{MAIN_SHA}/check-runs?check_name=Main%20Release%20Ready&filter=all&per_page=100&page=1",
                f"actions/runs?head_sha={MAIN_SHA}&event=push&per_page=30",
                f"commits/{MAIN_SHA}/check-runs?per_page=100&page=1",
                f"actions/artifacts?per_page=100&name=production-generation-verified-{MAIN_SHA}",
                "actions/workflows/ci.yml/runs?branch=main&event=push&per_page=10",
            ],
        )

    def test_observe_main_red_check_fails_closed_without_retry(self):
        def run(command, **_kwargs):
            endpoint = command[-1]
            if endpoint.endswith("/branches/main"):
                body = {"commit": {"sha": MAIN_SHA}}
            elif endpoint.endswith(f"/commits/{MAIN_SHA}/status"):
                body = {"state": "failure"}
            elif f"/commits/{MAIN_SHA}/check-runs?" in endpoint:
                body = {
                    "total_count": 1,
                    "check_runs": [
                        {
                            "name": "Main Release Ready",
                            "status": "completed",
                            "conclusion": "failure",
                            "started_at": "2026-10-22T14:10:00Z",
                            "completed_at": "2026-10-22T14:12:00Z",
                        }
                    ],
                }
            elif endpoint.startswith("repos/JovieInc/Jovie/actions/artifacts?"):
                body = {"artifacts": []}
            else:
                raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")
            return _gh_completed(
                command,
                f"HTTP/2.0 200 OK\r\n\r\n{json.dumps(body)}\n",
            )

        with (
            mock.patch.dict(
                os.environ,
                {
                    "FLEET_GATE_HTTP_CACHE": "off",
                    "FLEET_GATE_RELEASE_READY_POLL_SECONDS": "60",
                },
            ),
            mock.patch.object(MODULE.subprocess, "run", side_effect=run) as run_mock,
            mock.patch.object(MODULE.time, "sleep") as sleep,
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "red")
        self.assertEqual(observed["reason"], "required-check-failed")
        self.assertEqual(observed["failedChecks"], ["Main Release Ready"])
        self.assertNotIn("error", observed)
        sleep.assert_not_called()
        # Branch, status, name-filtered check-runs, marker, optional unfiltered page 1.
        self.assertEqual(run_mock.call_count, 5)

    def test_observe_main_uses_ci_job_when_check_runs_are_flooded(self):
        def github_response(_repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {"state": "success"}
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {"check_runs": [{"name": "enroll", "conclusion": "failure"}]}
            if endpoint.startswith("actions/runs?"):
                self.assertIn(f"head_sha={MAIN_SHA}", endpoint)
                self.assertIn("event=push", endpoint)
                return {
                    "workflow_runs": [
                        {
                            "id": 33549740322,
                            "path": ".github/workflows/ci.yml",
                            "head_sha": MAIN_SHA,
                            "event": "push",
                        }
                    ]
                }
            if endpoint.startswith("actions/runs/33549740322/jobs"):
                return {
                    "jobs": [
                        {
                            "name": "Main Release Ready",
                            "status": "completed",
                            "conclusion": "success",
                            "started_at": "2026-09-01T19:30:00Z",
                            "completed_at": "2026-09-01T19:30:04Z",
                        }
                    ]
                }
            if endpoint.startswith("actions/artifacts?"):
                self.assertIn(
                    f"name=production-generation-verified-{MAIN_SHA}", endpoint
                )
                return {"artifacts": []}
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        with mock.patch.object(MODULE, "gh_json", side_effect=github_response):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "green")
        self.assertEqual(observed["sha"], MAIN_SHA)
        self.assertEqual(observed["sourceGate"]["conclusion"], "success")
        self.assertEqual(observed["sourceGate"]["status"], "completed")
        self.assertEqual(observed["reason"], "required-checks-green-generation-unverified")
        self.assertFalse(observed["generationVerified"])

    def test_observe_main_uses_sentinel_when_branch_lookup_fails(self):
        with mock.patch.object(MODULE, "gh_json", side_effect=OSError("offline")):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "unknown")
        self.assertEqual(observed["sha"], MODULE.UNKNOWN_MAIN_SHA)

    def test_non_jovie_lane_binds_main_to_combined_status(self):
        """JOV-5340: sibling repos have no "Main Release Ready" job; main
        health binds to the repo's own combined commit status."""
        def github_response(repo: str, endpoint: str):
            self.assertEqual(repo, "JovieInc/LogYourBody")
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {"state": "success"}
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {
                    "check_runs": [
                        {
                            "name": "ci",
                            "status": "completed",
                            "conclusion": "success",
                        }
                    ]
                }
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        with mock.patch.object(MODULE, "gh_json", side_effect=github_response):
            observed = MODULE.observe_main("JovieInc/LogYourBody")

        self.assertEqual(observed["status"], "green")
        self.assertEqual(observed["sha"], MAIN_SHA)
        self.assertEqual(observed["sourceGate"]["name"], "combined-commit-status")

        def failing_response(repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {"state": "failure"}
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {"check_runs": []}
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        with mock.patch.object(MODULE, "gh_json", side_effect=failing_response):
            red = MODULE.observe_main("JovieInc/gbrain")

        self.assertEqual(red["status"], "red")


def _release_ready_success(started_at: str = "2026-10-22T14:10:00Z") -> dict[str, object]:
    return {
        "name": "Main Release Ready",
        "status": "completed",
        "conclusion": "success",
        "started_at": started_at,
        "completed_at": "2026-10-22T14:12:00Z",
    }


def _deployment_closed(observed: dict[str, object], code: str) -> None:
    signals = dict(GREEN_SIGNALS)
    signals["main"] = observed
    receipt = MODULE.evaluate(signals, "2026-10-22T14:16:00Z")
    if receipt["deploymentAdmission"]["allowed"]:
        raise AssertionError("deployment admission stayed open")
    codes = [reason["code"] for reason in receipt["reasons"]]
    if code not in codes:
        raise AssertionError(f"{code} not in {codes}")


class MainReleaseReadyPageAndPollTests(unittest.TestCase):
    """JOV-8338 wave 39794210914: d15d0c50's Main Release Ready lived on
    check-run page 3, and the push CI run did not exist yet when the gate
    observed main."""

    def _page_three_response(self, page_three: dict[str, object]):
        requested: list[str] = []

        def github_response(_repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {"state": "pending"}
            if (
                endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?")
                and "check_name=" not in endpoint
            ):
                # Short unfiltered page. The old scanner stops here and never
                # reaches the named check on page 3.
                return {
                    "total_count": 250,
                    "check_runs": [_check_run("enroll")],
                }
            if (
                f"commits/{MAIN_SHA}/check-runs?" in endpoint
                and "check_name=Main%20Release%20Ready" in endpoint
                and "filter=all" in endpoint
                and "per_page=100" in endpoint
            ):
                requested.append(endpoint)
                if endpoint.endswith("&page=1"):
                    return {
                        "total_count": 250,
                        "check_runs": [_check_run("enroll")],
                    }
                if endpoint.endswith("&page=2"):
                    return {
                        "total_count": 250,
                        "check_runs": [_check_run("enroll") for _ in range(100)],
                    }
                if endpoint.endswith("&page=3"):
                    return {"total_count": 250, "check_runs": [page_three]}
                raise AssertionError(f"unexpected named page: {endpoint}")
            if endpoint.startswith("actions/runs/424242/jobs"):
                return {
                    "jobs": [
                        {
                            "name": "Main Release Ready",
                            "status": "completed",
                            "conclusion": "success",
                            "started_at": "2026-10-10T02:25:00Z",
                            "completed_at": "2026-10-10T02:26:00Z",
                            "html_url": "https://example.test/job/424242",
                        }
                    ]
                }
            if endpoint.startswith("actions/runs?"):
                return {"workflow_runs": []}
            if endpoint.startswith("actions/workflows/ci.yml/runs?"):
                return {
                    "workflow_runs": [
                        {
                            "id": 424242,
                            "head_sha": "b" * 40,
                            "created_at": "2026-10-10T02:11:50Z",
                        }
                    ]
                }
            if endpoint.startswith("actions/artifacts?"):
                return {"artifacts": []}
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        return github_response, requested

    def test_named_check_on_page_three_is_found_when_first_page_is_short(self):
        github_response, requested = self._page_three_response(_release_ready_success())
        with mock.patch.object(MODULE, "gh_json", side_effect=github_response):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(
            [endpoint.rsplit("page=", 1)[-1] for endpoint in requested],
            ["1", "2", "3"],
        )
        self.assertEqual(observed["status"], "green")
        self.assertEqual(observed["sha"], MAIN_SHA)
        self.assertEqual(observed["sourceGate"]["conclusion"], "success")
        self.assertEqual(observed["reason"], "required-checks-green-generation-unverified")
        self.assertNotIn("ancestor", observed["reason"])

    def test_skipped_page_three_check_falls_back_when_push_ci_is_absent(self):
        """The wave shape: merge-group Main Release Ready is on page 3, and
        the exact-SHA push run does not exist yet. Finding the skipped check
        lets the ancestor fallback grade main. Missing it fails closed."""
        github_response, requested = self._page_three_response(
            {
                "name": "Main Release Ready",
                "status": "completed",
                "conclusion": "skipped",
                "started_at": "2026-10-22T14:02:51Z",
                "completed_at": "2026-10-22T14:02:52Z",
            }
        )
        now = MODULE.datetime(2026, 10, 10, 2, 50, tzinfo=MODULE.UTC)
        with (
            mock.patch.object(MODULE, "gh_json", side_effect=github_response),
            mock.patch.object(MODULE, "utc_now", return_value=now),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(
            [endpoint.rsplit("page=", 1)[-1] for endpoint in requested],
            ["1", "2", "3"],
        )
        self.assertEqual(observed["status"], "green")
        self.assertEqual(observed["reason"], "required-checks-green-ancestor-fallback")
        self.assertEqual(observed["sourceGate"]["ancestorSha"], "b" * 40)
        self.assertNotIn("Main Release Ready check is missing", observed["error"])

    def test_poll_budget_fits_inside_fleet_promotion_timeout(self):
        self.assertLessEqual(MODULE.MAIN_RELEASE_READY_POLL_BUDGET_SECONDS, 60)
        self.assertLess(
            MODULE.MAIN_RELEASE_READY_POLL_BUDGET_SECONDS + 120 + 40,
            5 * 60,
        )
        self.assertGreaterEqual(MODULE.CHECK_RUN_MAX_PAGES, 3)
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("FLEET_GATE_RELEASE_READY_POLL_SECONDS", None)
            self.assertEqual(MODULE._release_ready_poll_budget(), 60.0)
        with mock.patch.dict(
            os.environ, {"FLEET_GATE_RELEASE_READY_POLL_SECONDS": "nope"}
        ):
            self.assertEqual(
                MODULE._release_ready_poll_budget(),
                float(MODULE.MAIN_RELEASE_READY_POLL_BUDGET_SECONDS),
            )

    def _clock(self, budget: str):
        state = {"now": 0.0}
        sleeps: list[float] = []

        def monotonic() -> float:
            return state["now"]

        def sleep(seconds: float) -> None:
            state["now"] += seconds
            sleeps.append(seconds)

        return (
            sleeps,
            mock.patch.dict(
                os.environ, {"FLEET_GATE_RELEASE_READY_POLL_SECONDS": budget}
            ),
            mock.patch.object(MODULE.time, "monotonic", side_effect=monotonic),
            mock.patch.object(MODULE.time, "sleep", side_effect=sleep),
        )

    def _polling_response(self, checks_for_observation):
        observations = {"n": 0}

        def github_response(_repo: str, endpoint: str):
            if endpoint == "branches/main":
                observations["n"] += 1
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {"state": "pending"}
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return checks_for_observation(observations["n"])
            if endpoint.startswith("actions/runs?"):
                return {"workflow_runs": []}
            if endpoint.startswith("actions/workflows/ci.yml/runs?"):
                return {"workflow_runs": []}
            if endpoint.startswith("actions/artifacts?"):
                return {"artifacts": []}
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        return github_response, observations

    def test_polls_until_absent_release_ready_check_appears(self):
        def checks(observation: int):
            if observation < 3:
                return {"total_count": 0, "check_runs": []}
            return {"total_count": 1, "check_runs": [_release_ready_success()]}

        github_response, observations = self._polling_response(checks)
        sleeps, budget, monotonic, sleep = self._clock("15")
        with (
            budget,
            monotonic,
            sleep,
            mock.patch.object(MODULE, "gh_json", side_effect=github_response),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "green")
        self.assertEqual(observed["sourceGate"]["conclusion"], "success")
        self.assertEqual(sleeps, [5, 5])
        self.assertEqual(observations["n"], 3)
        self.assertLess(sum(sleeps), 15)

    def test_polls_while_release_ready_is_pending_then_reads_green(self):
        def checks(observation: int):
            if observation == 1:
                return {
                    "total_count": 1,
                    "check_runs": [
                        {
                            "name": "Main Release Ready",
                            "status": "in_progress",
                            "conclusion": None,
                            "started_at": "2026-10-22T14:10:00Z",
                        }
                    ],
                }
            return {"total_count": 1, "check_runs": [_release_ready_success()]}

        github_response, observations = self._polling_response(checks)
        sleeps, budget, monotonic, sleep = self._clock("15")
        with (
            budget,
            monotonic,
            sleep,
            mock.patch.object(MODULE, "gh_json", side_effect=github_response),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "green")
        self.assertEqual(observed["reason"], "required-checks-green-generation-unverified")
        self.assertEqual(sleeps, [5])
        self.assertEqual(observations["n"], 2)

    def test_absent_check_fails_closed_after_poll_budget(self):
        def checks(_observation: int):
            return {"total_count": 0, "check_runs": []}

        github_response, observations = self._polling_response(checks)
        sleeps, budget, monotonic, sleep = self._clock("10")
        with (
            budget,
            monotonic,
            sleep,
            mock.patch.object(MODULE, "gh_json", side_effect=github_response),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "unknown")
        self.assertEqual(observed["sha"], MAIN_SHA)
        self.assertEqual(observed["reason"], "required-check-missing")
        self.assertIn("no completed real attempt", observed["error"])
        self.assertIn("unresolved: missing", observed["error"])
        self.assertEqual(sleeps, [5, 5])
        self.assertLessEqual(sum(sleeps), 10)
        self.assertEqual(observations["n"], 3)
        _deployment_closed(observed, "main-unknown")

    def test_pending_check_fails_closed_after_poll_budget(self):
        def checks(_observation: int):
            return {
                "total_count": 1,
                "check_runs": [
                    {
                        "name": "Main Release Ready",
                        "status": "in_progress",
                        "conclusion": None,
                        "started_at": "2026-10-22T14:10:00Z",
                    }
                ],
            }

        github_response, observations = self._polling_response(checks)
        sleeps, budget, monotonic, sleep = self._clock("10")
        with (
            budget,
            monotonic,
            sleep,
            mock.patch.object(MODULE, "gh_json", side_effect=github_response),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "unknown")
        self.assertEqual(observed["reason"], "required-check-pending")
        self.assertIn("no completed real attempt", observed["error"])
        self.assertEqual(sleeps, [5, 5])
        self.assertEqual(observations["n"], 3)
        _deployment_closed(observed, "main-unknown")

    def test_pending_then_red_fails_closed_without_treating_it_as_green(self):
        def checks(observation: int):
            if observation == 1:
                return {
                    "total_count": 1,
                    "check_runs": [
                        {
                            "name": "Main Release Ready",
                            "status": "in_progress",
                            "conclusion": None,
                            "started_at": "2026-10-22T14:10:00Z",
                        }
                    ],
                }
            return {
                "total_count": 1,
                "check_runs": [
                    {
                        "name": "Main Release Ready",
                        "status": "completed",
                        "conclusion": "failure",
                        "started_at": "2026-10-22T14:10:00Z",
                        "completed_at": "2026-10-22T14:12:00Z",
                    }
                ],
            }

        github_response, observations = self._polling_response(checks)
        sleeps, budget, monotonic, sleep = self._clock("60")
        with (
            budget,
            monotonic,
            sleep,
            mock.patch.object(MODULE, "gh_json", side_effect=github_response),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "red")
        self.assertEqual(observed["reason"], "required-check-failed")
        self.assertEqual(observed["failedChecks"], ["Main Release Ready"])
        self.assertEqual(sleeps, [5])
        self.assertEqual(observations["n"], 2)
        _deployment_closed(observed, "main-not-green")

    def test_completed_red_does_not_poll(self):
        def checks(_observation: int):
            return {
                "total_count": 1,
                "check_runs": [
                    {
                        "name": "Main Release Ready",
                        "status": "completed",
                        "conclusion": "failure",
                        "started_at": "2026-10-22T14:10:00Z",
                        "completed_at": "2026-10-22T14:12:00Z",
                    }
                ],
            }

        github_response, observations = self._polling_response(checks)
        sleeps, budget, monotonic, sleep = self._clock("60")
        with (
            budget,
            monotonic,
            sleep,
            mock.patch.object(MODULE, "gh_json", side_effect=github_response),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "red")
        self.assertEqual(observed["reason"], "required-check-failed")
        self.assertEqual(sleeps, [])
        self.assertEqual(observations["n"], 1)
        _deployment_closed(observed, "main-not-green")


def _main_fixture(
    check_runs: list[dict[str, object]],
    artifacts: list[dict[str, object]] | None = None,
    combined_state: str = "pending",
    sha: str | None = None,
):
    """Deterministic observe_main fixture: one exact main head, its check runs,
    and the production-generation-verified-<sha> artifact listing."""
    sha = sha or MAIN_SHA

    def github_response(_repo: str, endpoint: str):
        if endpoint == "branches/main":
            return {"commit": {"sha": sha}}
        if endpoint == f"commits/{sha}/status":
            return {"state": combined_state}
        if endpoint.startswith(f"commits/{sha}/check-runs?"):
            return {"check_runs": check_runs}
        if endpoint.startswith("actions/runs?"):
            return {"workflow_runs": []}
        if endpoint.startswith("actions/workflows/ci.yml/runs?"):
            # JOV-8000 follow-up 28: the ancestor-fallback history query —
            # empty by default so pending/missing fixtures fail closed.
            return {"workflow_runs": []}
        if endpoint.startswith("actions/artifacts?"):
            return {"artifacts": artifacts or []}
        raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

    return github_response


def _check_run(
    name: str,
    status: str = "completed",
    conclusion: str | None = "success",
    started_at: str = "2026-10-01T00:00:00Z",
) -> dict[str, object]:
    return {
        "name": name,
        "status": status,
        "conclusion": conclusion,
        "started_at": started_at,
        "completed_at": started_at if status == "completed" else None,
    }


def _marker(sha: str | None = None, expired: bool = False, artifact_id: int = 1):
    return {
        "id": artifact_id,
        "name": f"production-generation-verified-{sha or MAIN_SHA}",
        "expired": expired,
    }


class MainHealthContractTests(unittest.TestCase):
    """JOV-4970 fixtures: promotion binds to the versioned required-check set
    plus exact generation evidence, never to every check run on the SHA."""

    def test_required_pending_is_unknown(self):
        with mock.patch.object(
            MODULE,
            "gh_json",
            side_effect=_main_fixture(
                [
                    _check_run(
                        "Main Release Ready", status="in_progress", conclusion=None
                    ),
                ],
                artifacts=[_marker()],
            ),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "unknown")
        self.assertEqual(observed["reason"], "required-check-pending")
        self.assertEqual(observed["pendingChecks"], ["Main Release Ready"])

    def test_optional_pending_stays_green_with_exact_marker(self):
        """The JOV-4970 incident shape: verified generation, required checks
        green, Generate Screenshots still running. Promotable."""
        with mock.patch.object(
            MODULE,
            "gh_json",
            side_effect=_main_fixture(
                [
                    _check_run("Main Release Ready"),
                    _check_run(
                        "Generate Screenshots",
                        status="in_progress",
                        conclusion=None,
                        started_at="2026-10-01T00:30:00Z",
                    ),
                ],
                artifacts=[_marker()],
            ),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "green")
        self.assertEqual(
            observed["reason"], "required-checks-green-generation-verified"
        )
        self.assertTrue(observed["generationVerified"])
        self.assertEqual(observed["pendingChecks"], ["Generate Screenshots"])
        checks = {entry["name"]: entry for entry in observed["checks"]}
        self.assertEqual(checks["Generate Screenshots"]["classification"], "optional")
        self.assertEqual(checks["Main Release Ready"]["classification"], "required")

    def test_required_failed_is_red(self):
        with mock.patch.object(
            MODULE,
            "gh_json",
            side_effect=_main_fixture(
                [_check_run("Main Release Ready", conclusion="failure")],
                artifacts=[_marker()],
            ),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "red")
        self.assertEqual(observed["reason"], "required-check-failed")

    def test_optional_failed_does_not_flip_global_main_red(self):
        with mock.patch.object(
            MODULE,
            "gh_json",
            side_effect=_main_fixture(
                [
                    _check_run("Main Release Ready"),
                    _check_run("Generate Screenshots", conclusion="failure"),
                ],
                artifacts=[_marker()],
            ),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "green")
        self.assertEqual(observed["failedChecks"], ["Generate Screenshots"])
        checks = {entry["name"]: entry for entry in observed["checks"]}
        self.assertEqual(checks["Generate Screenshots"]["verdict"], "failed")

    def test_stale_marker_is_not_verified(self):
        with mock.patch.object(
            MODULE,
            "gh_json",
            side_effect=_main_fixture(
                [_check_run("Main Release Ready")],
                artifacts=[_marker(expired=True)],
            ),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "green")
        self.assertFalse(observed["generationVerified"])
        self.assertTrue(observed["marker"]["stale"])

    def test_exact_marker_binds_generation(self):
        with mock.patch.object(
            MODULE,
            "gh_json",
            side_effect=_main_fixture(
                [_check_run("Main Release Ready")],
                artifacts=[_marker(artifact_id=42)],
            ),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertTrue(observed["generationVerified"])
        self.assertEqual(observed["marker"]["artifactId"], 42)

    def test_main_advancement_unbinds_prior_generation_marker(self):
        """A marker preserved for the previous main head never verifies the
        advanced SHA; its name is sha-bound."""
        prior_sha = "b" * 40
        with mock.patch.object(
            MODULE,
            "gh_json",
            side_effect=_main_fixture(
                [_check_run("Main Release Ready")],
                artifacts=[_marker(sha=prior_sha)],
            ),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "green")
        self.assertFalse(observed["generationVerified"])
        self.assertEqual(
            observed["marker"]["name"],
            f"production-generation-verified-{MAIN_SHA}",
        )


class ProductionHealthTests(unittest.TestCase):
    def setUp(self):
        # HTTP responses are fixtures; record the real retry schedule without
        # waiting for wall time. unittest restores sleep after each case.
        self.sleep = self.enterContext(mock.patch.object(MODULE.time, "sleep"))

    def test_default_uses_the_dedicated_deploy_health_contract(self):
        with (
            mock.patch.dict(os.environ, {"JOVIE_PRODUCTION_HEALTH_URL": ""}),
            mock.patch.object(sys, "argv", [str(GATE)]),
        ):
            args = MODULE.parse_args()

        self.assertEqual(args.production_url, "https://jov.ie/api/health/deploy")

    def test_default_queue_backpressure_threshold_is_fifteen(self):
        with mock.patch.object(sys, "argv", [str(GATE)]):
            args = MODULE.parse_args()

        self.assertEqual(args.queue_target, 15)

    def test_deploy_health_healthy_is_green_and_bound_to_deployed_sha(self):
        url = "https://jov.ie/api/health/deploy"
        router = urlopen_router(
            {
                "/api/health/deploy": {"status": "healthy"},
                "/api/health/build-info": {"commitSha": "a" * 40},
            }
        )

        with mock.patch.object(MODULE.urllib.request, "urlopen", side_effect=router):
            observed = MODULE.observe_production(url)

        self.assertEqual(
            observed,
            {
                "status": "green",
                "url": url,
                "reportedStatus": "healthy",
                "dependencies": {
                    "vercel-alias": {"status": "green", "detail": "canonical alias resolved without redirect"},
                    # Unrouted in this fixture: the bounded transport retry
                    # exhausts and the unknown carries the last attempt's
                    # transport reason (JOV-9971: a blip is not a verdict,
                    # but an unobservable probe still blocks visibly).
                    "database": {"status": "unknown", "detail": mock.ANY},
                },
                "deployedSha": "a" * 40,
            },
        )
        database = observed["dependencies"]["database"]
        self.assertTrue(
            database["detail"].startswith(
                "database health probe: transport or malformed response after 3 attempts"
            ),
            database["detail"],
        )
        self.assertIn("database fixture unavailable", database["detail"])
        self.assertEqual(self.sleep.call_args_list, [mock.call(1), mock.call(2)])

    def test_legacy_ok_status_remains_compatible_for_explicit_overrides(self):
        url = "https://example.test/health"
        router = urlopen_router(
            {
                "/health": {"status": "ok"},
                "/build-info": {"commitSha": "a" * 40},
            }
        )

        with mock.patch.object(MODULE.urllib.request, "urlopen", side_effect=router):
            observed = MODULE.observe_production(url)

        self.assertEqual(observed["status"], "green")
        self.assertEqual(observed["reportedStatus"], "ok")
        self.assertEqual(observed["deployedSha"], "a" * 40)
        self.assertEqual(self.sleep.call_args_list, [mock.call(1), mock.call(2)])

    def test_anonymous_liveness_healthy_is_green(self):
        url = "https://jov.ie/api/health/deploy"
        router = urlopen_router(
            {
                "/api/health/deploy": {
                    "healthy": True,
                    "timestamp": "2026-10-02T00:00:00.000Z",
                },
                "/api/health/build-info": {"commitSha": "b" * 40},
            }
        )

        with mock.patch.object(MODULE.urllib.request, "urlopen", side_effect=router):
            observed = MODULE.observe_production(url)

        self.assertEqual(observed["status"], "green")
        self.assertEqual(observed["reportedStatus"], "healthy")
        self.assertEqual(observed["dependencies"]["database"]["status"], "unknown")
        self.assertEqual(observed["deployedSha"], "b" * 40)
        self.assertEqual(self.sleep.call_args_list, [mock.call(1), mock.call(2)])

    def test_green_health_without_build_info_is_green_but_unbound(self):
        url = "https://jov.ie/api/health/deploy"
        router = urlopen_router(
            {
                "/api/health/deploy": {"status": "healthy"},
                "/api/health/build-info": MODULE.urllib.error.URLError("down"),
            }
        )

        with mock.patch.object(MODULE.urllib.request, "urlopen", side_effect=router):
            observed = MODULE.observe_production(url)

        self.assertEqual(observed["status"], "green")
        self.assertIsNone(observed["deployedSha"])
        self.assertIn("build-info-observation-failed", observed["buildInfoError"])
        self.assertEqual(self.sleep.call_args_list, [mock.call(1), mock.call(2)])

    def test_unhealthy_deploy_contract_is_red(self):
        url = "https://jov.ie/api/health/deploy"
        response = FakeResponse(url, {"status": "unhealthy"})

        with mock.patch.object(MODULE.urllib.request, "urlopen", return_value=response):
            observed = MODULE.observe_production(url)

        self.assertEqual(observed["status"], "red")
        self.assertEqual(observed["reportedStatus"], "unhealthy")

    def test_malformed_unhashable_status_fails_closed(self):
        url = "https://jov.ie/api/health/deploy"
        response = FakeResponse(url, {"status": {"unexpected": True}})

        with mock.patch.object(MODULE.urllib.request, "urlopen", return_value=response):
            observed = MODULE.observe_production(url)

        self.assertEqual(observed["status"], "red")
        self.assertEqual(observed["reportedStatus"], {"unexpected": True})

    def test_non_jovie_repo_does_not_inherit_the_jovie_production_url(self):
        """JOV-5340: LYB/Symphony/gbrain must not observe jov.ie's SHA."""
        for repo in ("JovieInc/LogYourBody", "JovieInc/gbrain", "itstimwhite/symphony"):
            with self.subTest(repo=repo):
                with (
                    mock.patch.dict(
                        os.environ,
                        {
                            "JOVIE_PRODUCTION_HEALTH_URL": "",
                            "GEM_PRIORITY_GATE_REPO": "",
                            "GEM_PR_DRAIN_REPO": "",
                        },
                    ),
                    mock.patch.object(sys, "argv", [str(GATE), "--repo", repo]),
                ):
                    args = MODULE.parse_args()
                self.assertIsNone(args.production_url)

    def test_repository_bound_production_binds_deployed_sha_to_main(self):
        bound = MODULE.repository_bound_production(
            {"status": "green", "sha": MAIN_SHA}
        )
        self.assertEqual(bound["status"], "green")
        self.assertEqual(bound["deployedSha"], MAIN_SHA)
        self.assertEqual(
            bound["source"], "repository-main-no-production-lane"
        )
        unbound = MODULE.repository_bound_production({"status": "unknown"})
        self.assertEqual(unbound["status"], "unknown")
        self.assertIsNone(unbound["deployedSha"])


class DatabaseObservationTests(unittest.TestCase):
    URL = "https://jov.ie/api/health/deploy"
    DB_URL = "https://jov.ie/api/health/db"

    def setUp(self):
        self.sleep = self.enterContext(mock.patch.object(MODULE.time, "sleep"))

    def observe(self, probe, *, origin=URL, deploy=None):
        now = MODULE.utc_now()
        calls = []

        def open_url(url, timeout=0):
            calls.append(url)
            if url == origin:
                return FakeResponse(url, deploy or {"healthy": True, "timestamp": MODULE.isoformat(now)})
            if url.endswith("/api/health/db"):
                if isinstance(probe, Exception):
                    raise probe
                if isinstance(probe, FakeResponse):
                    return probe
                return FakeResponse(url, probe)
            if url.endswith("/build-info"):
                return FakeResponse(url, {"commitSha": "a" * 40})
            raise AssertionError(url)

        with (
            mock.patch.object(MODULE, "utc_now", return_value=now),
            mock.patch.object(MODULE.urllib.request, "urlopen", side_effect=open_url),
        ):
            result = MODULE.observe_production(origin)
        return result, calls

    def test_stripped_deploy_liveness_uses_the_dedicated_database_probe(self):
        result, calls = self.observe({"healthy": True, "timestamp": MODULE.isoformat(MODULE.utc_now())})
        self.assertEqual(result["status"], "green")
        self.assertEqual(result["dependencies"]["database"]["status"], "green")
        self.assertEqual(calls.count(self.DB_URL), 1)
        self.assertEqual(result["deployedSha"], "a" * 40)
        self.sleep.assert_not_called()

    def test_database_failure_remains_red_despite_green_deploy_diagnostics(self):
        payload = {"healthy": False, "timestamp": MODULE.isoformat(MODULE.utc_now())}
        for probe in (payload, FakeResponse(self.DB_URL, payload, 503),
                      MODULE.urllib.error.HTTPError(self.DB_URL, 503, "unhealthy", {}, io.BytesIO(json.dumps(payload).encode()))):
            with self.subTest(probe=type(probe).__name__):
                result, _ = self.observe(probe, deploy={"healthy": True, "checks": {"database": {"ok": True}}})
                self.assertEqual(result["dependencies"]["database"]["status"], "red")

    def test_malformed_stale_future_and_untyped_database_evidence_is_unknown(self):
        now = MODULE.utc_now()
        for payload in (
            [], {}, {"healthy": "true", "timestamp": MODULE.isoformat(now)},
            {"healthy": 1, "timestamp": MODULE.isoformat(now)},
            {"status": "ok", "checks": {"database": {"ok": True}}},
            {"healthy": True, "timestamp": "malformed"},
            {"healthy": True, "timestamp": now.replace(tzinfo=None).isoformat()},
            {"healthy": True, "timestamp": MODULE.isoformat(now - MODULE.timedelta(minutes=11))},
            {"healthy": True, "timestamp": MODULE.isoformat(now + MODULE.timedelta(minutes=1))},
        ):
            with self.subTest(payload=payload):
                result, _ = self.observe(payload)
                self.assertEqual(result["dependencies"]["database"]["status"], "unknown")

    def test_redirect_transport_and_non_success_cannot_report_database_green(self):
        payload = {"healthy": True, "timestamp": MODULE.isoformat(MODULE.utc_now())}
        for probe, attempts, delays in (
            (FakeResponse("https://other.test/api/health/db", payload), 1, []),
            (FakeResponse("https://jov.ie/other", payload), 1, []),
            (FakeResponse(self.DB_URL, payload, 302), 1, []),
            (FakeResponse(self.DB_URL, payload, 503), 1, []),
            (FakeResponse(self.DB_URL, payload, 429), 1, []),
            (MODULE.urllib.error.URLError("down"), 3, [1, 2]),
            (MODULE.urllib.error.HTTPError(self.DB_URL, 503, "unhealthy", {}, io.BytesIO(b"not json")), 3, [1, 2]),
        ):
            with self.subTest(probe=type(probe).__name__):
                self.sleep.reset_mock()
                result, calls = self.observe(probe)
                self.assertNotEqual(result["dependencies"]["database"]["status"], "green")
                self.assertEqual(calls.count(self.DB_URL), attempts)
                self.assertEqual(self.sleep.call_args_list, [mock.call(delay) for delay in delays])

    def observe_sequence(self, probes, *, origin=URL, deploy=None):
        """Feed urlopen responses/exceptions in sequence per probe attempt."""
        now = MODULE.utc_now()
        calls = []

        def open_url(url, timeout=0):
            calls.append(url)
            if url == origin:
                return FakeResponse(url, deploy or {"healthy": True, "timestamp": MODULE.isoformat(now)})
            if url.endswith("/api/health/db"):
                attempt_index = len([c for c in calls if c.endswith("/api/health/db")]) - 1
                probe = probes[attempt_index]
                if isinstance(probe, Exception):
                    raise probe
                if isinstance(probe, FakeResponse):
                    return probe
                return FakeResponse(url, probe)
            if url.endswith("/build-info"):
                return FakeResponse(url, {"commitSha": "a" * 40})
            raise AssertionError(url)

        with (
            mock.patch.object(MODULE, "utc_now", return_value=now),
            mock.patch.object(MODULE.urllib.request, "urlopen", side_effect=open_url),
        ):
            result = MODULE.observe_production(origin)
        return result, calls

    def test_transport_blip_is_retried_and_reports_green(self):
        # One connection blip is not a database verdict: the bounded retry
        # observes the real signal on the next attempt (JOV-9971 fleet freeze).
        result, calls = self.observe_sequence([
            MODULE.urllib.error.URLError("connection reset"),
            {"healthy": True, "timestamp": MODULE.isoformat(MODULE.utc_now())},
        ])
        self.assertEqual(result["dependencies"]["database"]["status"], "green")
        self.assertEqual(calls.count(self.DB_URL), 2)
        self.sleep.assert_called_once_with(1)

    def test_persistent_transport_failure_reports_unknown_after_bounded_retries(self):
        # A genuinely unobservable probe must still block visibly: the bounded
        # retries exhaust and the unknown carries the transport reason.
        result, calls = self.observe_sequence([
            MODULE.urllib.error.URLError("down"),
            MODULE.urllib.error.URLError("down"),
            MODULE.urllib.error.URLError("down"),
            MODULE.urllib.error.URLError("down"),
        ])
        database = result["dependencies"]["database"]
        self.assertEqual(database["status"], "unknown")
        self.assertIn(f"after {MODULE.DATABASE_PROBE_ATTEMPTS} attempts", database["detail"])
        self.assertEqual(calls.count(self.DB_URL), 3)
        self.assertEqual(self.sleep.call_args_list, [mock.call(1), mock.call(2)])

    def test_edge_error_page_is_retried_and_never_a_verdict(self):
        result, calls = self.observe_sequence([
            MODULE.urllib.error.HTTPError(
                self.DB_URL, 503, "overloaded", {}, io.BytesIO(b"<html>busy</html>")
            ),
            {"healthy": True, "timestamp": MODULE.isoformat(MODULE.utc_now())},
        ])
        self.assertEqual(result["dependencies"]["database"]["status"], "green")
        self.assertEqual(calls.count(self.DB_URL), 2)
        self.sleep.assert_called_once_with(1)

    def test_malformed_liveness_schema_is_authoritative_and_not_retried(self):
        # A parseable document with a broken schema is the endpoint lying, not
        # a blip: single attempt, immediate unknown.
        result, calls = self.observe_sequence([{"healthy": "true", "timestamp": "x"}])
        self.assertEqual(result["dependencies"]["database"]["status"], "unknown")
        self.assertEqual(calls.count(self.DB_URL), 1)
        self.sleep.assert_not_called()

    def test_probe_is_bound_to_the_configured_origin_without_credentials(self):
        payload = {"healthy": True, "timestamp": MODULE.isoformat(MODULE.utc_now())}
        origin = "https://staged.example.test:8443/api/health/deploy"
        result, calls = self.observe(payload, origin=origin)
        self.assertEqual(result["dependencies"]["database"]["status"], "green")
        self.assertIn("https://staged.example.test:8443/api/health/db", calls)
        self.assertNotIn(self.DB_URL, calls)
        credential_fixture = MODULE.urllib.parse.urlunsplit((
            "https", "fixture-user:fixture-password@example.test", "/api/health/deploy", "", ""))
        for origin in ("http://jov.ie/api/health/deploy", credential_fixture,
                       "https://jov.ie/api/health/deploy?token=secret", "https://jov.ie/api/health/deploy#fragment"):
            with self.subTest(origin=origin):
                result, calls = self.observe(payload, origin=origin)
                self.assertEqual(result["dependencies"]["database"]["status"], "unknown")
                self.assertFalse(any(url.endswith("/api/health/db") for url in calls))

    def test_scoped_admission_keeps_database_and_freshness_holds_with_advisory_screenshots(self):
        from scoped_admission import build_scoped_admission
        now = MODULE.utc_now()
        request = {"consumer": "deployment", "surface": "production-web", "repository": "JovieInc/Jovie",
                   "revision": "a" * 40, "mutation": "promote-staged-web-release", "riskLane": "high"}
        for db_healthy, screenshot_failed in ((None, True), (True, True), (None, False), (True, False)):
            expected = {"database"} if db_healthy is None else set()
            production, _ = self.observe({"healthy": db_healthy, "timestamp": MODULE.isoformat(now)})
            receipt = {"observedAt": MODULE.isoformat(now), "signals": {
                "production": production, "main": {"status": "green", "checks": [
                    {"name": "Generate Screenshots", "classification": "optional", "verdict": "failed" if screenshot_failed else "success"}]},
                "integrity": {"status": "clear"}, "controller": {"status": "failed"},
                "concurrencyEvidence": {"accepted": False},
                "closureHealth": {"repository": "JovieInc/Jovie", "newIssueIntakeAllowed": False}}}
            admission = build_scoped_admission(receipt, request, now)
            self.assertEqual({row["signal"] for row in admission["relevantBlockers"]}, expected)
            self.assertEqual(admission["allowed"], not expected)
            self.assertEqual(
                any(row["signal"] == "check:Generate Screenshots" and row["status"] == "unhealthy"
                    for row in admission["unrelatedDegradations"]),
                screenshot_failed,
            )
            # Appending healthy evidence cannot erase the original unknown.
            extra = {**request, "healthSignals": [{"signal": "database", "status": "green", "proof": "untrusted"}]}
            self.assertEqual(build_scoped_admission(receipt, extra, now)["allowed"], not expected)
            stale = {**receipt, "observedAt": MODULE.isoformat(now - MODULE.timedelta(minutes=11))}
            stale_admission = build_scoped_admission(stale, request, now)
            self.assertFalse(stale_admission["allowed"])
            self.assertEqual(
                {row["signal"] for row in stale_admission["relevantBlockers"]},
                expected | {"receipt-freshness"},
            )


MAIN_SHA = "a3eeefdd4dc681d1c9b5b4385720d661f5129137"


def lane_capacity(
    ready: int = 0,
    budget: int = 15,
    observed_at: MODULE.datetime | None = None,
    repository: str = "JovieInc/Jovie",
) -> dict[str, object]:
    return {
        "schema": "jovie-lane-capacity/v2",
        "observedAt": MODULE.isoformat(observed_at or MODULE.utc_now()),
        "repositories": {repository: {"ready": ready, "budget": budget}},
        "defaultLaneBudget": 4,
        "lanes": {},
        "sharedResources": {},
    }

def capacity_evidence(target: int = 4, observed_at: str | None = None) -> dict[str, object]:
    return FIXTURES.capacity_evidence(MODULE, target, observed_at)


GREEN_SIGNALS: dict[str, object] = FIXTURES.green_signals(
    MODULE, MAIN_SHA, lane_capacity, capacity_evidence
)


def run_main(
    argv: list[str], signals: dict[str, object] | None = None
) -> tuple[int, str, str]:
    stdout = io.StringIO()
    stderr = io.StringIO()
    with (
        mock.patch.object(sys, "argv", argv),
        mock.patch.object(
            MODULE,
            "observe_signals",
            return_value=dict(GREEN_SIGNALS if signals is None else signals),
        ),
        contextlib.redirect_stdout(stdout),
        contextlib.redirect_stderr(stderr),
    ):
        exit_code = MODULE.main()
    return exit_code, stdout.getvalue(), stderr.getvalue()


AUTOENROLL_RECEIPT_JQ = """
.schema == "jovie-fleet-gate/v1" and
(.observedAt | type == "string") and
(try (.signals.main.sha | test("^[0-9a-f]{40}$")) catch false) and
(.signals.integrity.status | IN("clear", "resolved", "active", "invalid")) and
(.signals.closureHealth.schema == "jovie-closure-health/v1") and
(.signals.closureHealth.newIssueIntakeAllowed | type == "boolean") and
(.closureAdmission.newIssueIntakeAllowed | type == "boolean") and
(.promotionAdmission.allowed | type == "boolean") and
(.isolatedPromotionAdmission.allowed | type == "boolean") and
(.promotionMode | IN("normal", "isolated-only", "controller-repair-only", "draft-only", "hold-intake", "blocked"))
""".strip()


def autoenroll_receipt_query() -> str:
    content = (ROOT / "scripts/fleet-gate/evaluate-fleet-gate.sh").read_text(encoding="utf-8")
    for clause in AUTOENROLL_RECEIPT_JQ.split(" and\n"):
        if clause not in content:
            raise AssertionError(
                f"evaluate-fleet-gate.sh is missing fleet receipt jq clause: {clause}"
            )
    return AUTOENROLL_RECEIPT_JQ


def receipt_satisfies_autoenroll(receipt: dict[str, object]) -> bool:
    sha = (
        receipt.get("signals", {}).get("main", {}).get("sha")
        if isinstance(receipt.get("signals"), dict)
        else None
    )
    integrity = (
        receipt.get("signals", {}).get("integrity", {}).get("status")
        if isinstance(receipt.get("signals"), dict)
        else None
    )
    promotion = receipt.get("promotionAdmission")
    isolated = receipt.get("isolatedPromotionAdmission")
    closure_signal = (
        receipt.get("signals", {}).get("closureHealth")
        if isinstance(receipt.get("signals"), dict)
        else None
    )
    closure_admission = receipt.get("closureAdmission")
    return (
        receipt.get("schema") == "jovie-fleet-gate/v1"
        and isinstance(receipt.get("observedAt"), str)
        and isinstance(sha, str)
        and bool(re.fullmatch(r"[0-9a-f]{40}", sha))
        and integrity in {"clear", "resolved", "active", "invalid"}
        and isinstance(closure_signal, dict)
        and closure_signal.get("schema") == "jovie-closure-health/v1"
        and isinstance(closure_signal.get("newIssueIntakeAllowed"), bool)
        and isinstance(closure_admission, dict)
        and isinstance(closure_admission.get("newIssueIntakeAllowed"), bool)
        and isinstance(promotion, dict)
        and isinstance(promotion.get("allowed"), bool)
        and isinstance(isolated, dict)
        and isinstance(isolated.get("allowed"), bool)
        and receipt.get("promotionMode")
        in {"normal", "isolated-only", "controller-repair-only", "draft-only", "hold-intake", "blocked"}
    )


def jq_accepts_autoenroll_receipt(receipt: dict[str, object]) -> bool:
    jq = shutil.which("jq")
    if jq is None:
        raise AssertionError("jq is required to prove the Auto-Enroll workflow contract")
    result = subprocess.run(
        [jq, "-e", autoenroll_receipt_query()],
        input=json.dumps(receipt),
        capture_output=True,
        text=True,
        check=False,
    )
    return result.returncode == 0


class WriterLockTests(unittest.TestCase):
    def test_contested_lock_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "gate"
            held = MODULE.acquire_writer_lock(state_dir)
            try:
                with self.assertRaises(TimeoutError):
                    MODULE.acquire_writer_lock(state_dir, timeout_seconds=0.3)
            finally:
                MODULE.release_writer_lock(held)

    def test_released_lock_allows_the_next_writer(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "gate"
            first = MODULE.acquire_writer_lock(state_dir)
            MODULE.release_writer_lock(first)
            second = MODULE.acquire_writer_lock(state_dir, timeout_seconds=1.0)
            MODULE.release_writer_lock(second)


class StaleAlarmTests(unittest.TestCase):
    def alarm(self, state_dir: pathlib.Path) -> str:
        stderr = io.StringIO()
        with contextlib.redirect_stderr(stderr):
            MODULE.alarm_if_previous_receipt_stale(state_dir, MODULE.utc_now())
        return stderr.getvalue()

    def test_missing_receipt_alarms(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "gate"
            state_dir.mkdir()
            self.assertIn("no persisted receipt exists", self.alarm(state_dir))

    def test_stale_receipt_alarms_with_age(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "gate"
            state_dir.mkdir()
            stale_at = MODULE.utc_now() - MODULE.RECEIPT_STALE_AFTER - MODULE.timedelta(minutes=1)
            (state_dir / "latest.json").write_text(
                json.dumps({"schema": MODULE.SCHEMA, "observedAt": MODULE.isoformat(stale_at)}),
                encoding="utf-8",
            )
            self.assertIn("stale", self.alarm(state_dir))

    def test_malformed_receipt_alarms(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "gate"
            state_dir.mkdir()
            (state_dir / "latest.json").write_text("not json", encoding="utf-8")
            self.assertIn("could not be read", self.alarm(state_dir))

    def test_fresh_receipt_stays_silent(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "gate"
            state_dir.mkdir()
            (state_dir / "latest.json").write_text(
                json.dumps(
                    {"schema": MODULE.SCHEMA, "observedAt": MODULE.isoformat(MODULE.utc_now())}
                ),
                encoding="utf-8",
            )
            self.assertEqual(self.alarm(state_dir), "")


class PreviousClosureHealthTests(unittest.TestCase):
    def test_boundary_offset_timestamp_is_treated_as_missing_history(self):
        self.assertIsNone(MODULE.parse_time("0001-01-01T00:00:00+14:00"))

    def test_null_signals_in_persisted_receipt_is_ignored(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp)
            (state_dir / "latest.json").write_text(
                json.dumps({"schema": MODULE.SCHEMA, "signals": None}),
                encoding="utf-8",
            )

            self.assertIsNone(MODULE.previous_closure_health(state_dir))

    def test_valid_typed_closure_health_is_preserved(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp)
            expected = {
                "schema": MODULE.CLOSURE_HEALTH_SCHEMA,
                "status": "grace",
                "episodeId": "closure-health-episode",
            }
            (state_dir / "latest.json").write_text(
                json.dumps(
                    {"schema": MODULE.SCHEMA, "signals": {"closureHealth": expected}}
                ),
                encoding="utf-8",
            )

            self.assertEqual(MODULE.previous_closure_health(state_dir), expected)


class ConcurrencyObservationTests(unittest.TestCase):
    def test_missing_capacity_evidence_is_typed_and_unaccepted(self):
        with tempfile.TemporaryDirectory() as tmp:
            evidence = MODULE.observe_concurrency(
                pathlib.Path(tmp) / "concurrency.json",
                MODULE.utc_now(),
            )

        self.assertEqual(
            evidence,
            {
                "schema": MODULE.CONCURRENCY_SCHEMA,
                "accepted": False,
                "reason": "capacity-evidence-missing",
            },
        )

    def test_non_object_capacity_evidence_is_typed_and_unaccepted(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "concurrency.json"
            path.write_text("null\n", encoding="utf-8")

            evidence = MODULE.observe_concurrency(path, MODULE.utc_now())

        self.assertEqual(
            evidence,
            {
                "schema": MODULE.CONCURRENCY_SCHEMA,
                "accepted": False,
                "reason": "capacity-evidence-malformed",
            },
        )

    def test_missing_capacity_does_not_collapse_live_signal_observation(self):
        now = MODULE.utc_now()
        main = {
            "status": "green",
            "sha": MAIN_SHA,
            "sourceGate": {
                "status": "completed",
                "conclusion": "success",
                "completedAt": MODULE.isoformat(now),
            },
        }
        controller_signal = {
            "status": "green",
            "kind": "symphony",
            "source": "live",
            "observedAt": MODULE.isoformat(now),
        }
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            args = MODULE.argparse.Namespace(
                repo="JovieInc/Jovie",
                queue_target=15,
                production_url="https://example.test/api/health/deploy",
                symphony_url="http://127.0.0.1:4041/api/v1/state",
                lease_guard_bin="/missing/symphony-lease-guard",
                state_dir=state_dir,
                integrity_receipt=None,
                concurrency_evidence=None,
                independent_review_receipt=None,
            )
            with (
                mock.patch.object(MODULE, "observe_main", return_value=main),
                mock.patch.object(MODULE, "observe_ci_audit", return_value=None) as audit_observer,
                mock.patch.object(
                    MODULE,
                    "observe_production",
                    return_value={"status": "green", "deployedSha": MAIN_SHA},
                ),
                mock.patch.object(
                    MODULE,
                    "observe_controller",
                    return_value=controller_signal,
                ) as controller_observer,
                mock.patch.object(
                    MODULE,
                    "observe_integrity",
                    return_value={"status": "clear"},
                ),
                mock.patch.object(
                    MODULE,
                    "observe_queue",
                    return_value={
                        "repository": "JovieInc/Jovie",
                        "status": "known",
                        "eligiblePrs": 0,
                        "greenReadyPrs": 0,
                        "target": 15,
                        "laneCapacity": lane_capacity(observed_at=now),
                    },
                ) as queue_observer,
                mock.patch.object(
                    MODULE,
                    "observe_closure_health",
                    return_value=GREEN_SIGNALS["closureHealth"],
                ) as closure_observer,
                mock.patch.object(MODULE, "previous_closure_health", return_value=None),
                mock.patch.object(
                    MODULE,
                    "observe_lease",
                    return_value={"status": "unknown", "reason": "missing"},
                ),
                mock.patch.object(
                    MODULE,
                    "observe_fallback_seats",
                    return_value=MODULE._unavailable_fallback_seats("test-fixture"),
                ),
            ):
                signals = MODULE.observe_signals(args, now)

        controller_observer.assert_called_once_with(
            args.symphony_url,
            snapshot_path=MODULE.fleet_sidecar_path(
                state_dir, args.repo, "controller-snapshot.json"
            ),
            now=now,
        )
        closure_observer.assert_called_once_with(
            args.repo,
            None,
            now,
            controller_observation=controller_signal,
        )
        self.assertIs(signals["controller"], controller_signal)
        self.assertIs(
            closure_observer.call_args.kwargs["controller_observation"],
            controller_signal,
        )

        audit_observer.assert_called_once_with("JovieInc/Jovie", main["sha"], MODULE.gh_json,
                                              targets=GREEN_SIGNALS["closureHealth"].get("lifecycleActions", []))

        self.assertEqual(
            signals["concurrencyEvidence"],
            {
                "schema": MODULE.CONCURRENCY_SCHEMA,
                "accepted": False,
                "reason": "capacity-evidence-missing",
            },
        )
        # The lane shape remains valid while mutation admission closes.
        self.assertEqual(queue_observer.call_args.args[2], 1)
        receipt = MODULE.evaluate(signals, MODULE.isoformat(now))
        self.assertEqual(receipt["signals"]["main"]["sha"], MAIN_SHA)
        self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])
        self.assertTrue(receipt["remediationAdmission"]["localAllowed"])
        self.assertFalse(receipt["remediationAdmission"]["pushAllowed"])
        self.assertEqual(receipt["remediationAdmission"]["maxConcurrent"], 0)
        self.assertEqual(receipt["concurrency"]["gem"]["maxConcurrent"], 0)


def fallback_seat_signal(grok: bool, kimi: bool) -> dict[str, object]:
    return {
        "schema": "gem-fallback-seats/v1",
        "observedAt": MODULE.isoformat(MODULE.utc_now()),
        "providers": {
            "grok": {
                "available": grok,
                "reason": "ready" if grok else "probe-failed",
            },
            "kimi": {
                "available": kimi,
                "reason": "ready" if kimi else "probe-failed",
            },
        },
        "availableSeats": int(grok) + int(kimi),
    }


class FallbackSeatTests(unittest.TestCase):
    """JOV-5913: unbound-repair concurrency follows live Grok/Kimi OAuth seats."""

    def evaluate_unbound(self, **overrides: object) -> dict[str, object]:
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green", "deployedSha": "b" * 7}
        signals.update(overrides)
        return MODULE.evaluate(signals, MODULE.isoformat(MODULE.utc_now()))

    def test_unbound_repair_scales_to_eight_with_both_oauth_seats(self):
        receipt = self.evaluate_unbound(
            fallbackSeats=fallback_seat_signal(True, True)
        )
        admission = receipt["productionUnboundRepairAdmission"]
        self.assertEqual(receipt["promotionMode"], "hold-intake")
        self.assertTrue(admission["allowed"])
        self.assertEqual(admission["maxConcurrent"], 8)
        self.assertFalse(admission["deploymentsAllowed"])
        self.assertEqual(receipt["signals"]["fallbackSeats"]["availableSeats"], 2)

    def test_unbound_repair_scales_to_four_with_one_oauth_seat(self):
        for grok, kimi in ((True, False), (False, True)):
            with self.subTest(grok=grok, kimi=kimi):
                receipt = self.evaluate_unbound(
                    fallbackSeats=fallback_seat_signal(grok, kimi)
                )
                self.assertEqual(
                    receipt["productionUnboundRepairAdmission"]["maxConcurrent"], 4
                )

    def test_missing_seat_evidence_keeps_useful_turn_scale(self):
        receipt = self.evaluate_unbound()
        self.assertEqual(
            receipt["productionUnboundRepairAdmission"]["maxConcurrent"], 4
        )

    def test_malformed_seat_evidence_fails_closed_without_useful_turns(self):
        stale_capacity = {
            "schema": "gem-concurrency-evidence/v1",
            "accepted": False,
            "reason": "capacity-evidence-missing-malformed-or-stale",
        }
        malformed = [
            {"schema": "other"},
            {"schema": "gem-fallback-seats/v1", "providers": {}},
            {
                "schema": "gem-fallback-seats/v1",
                "providers": {
                    "grok": {"available": "yes"},
                    "kimi": {"available": True},
                },
            },
        ]
        for evidence in malformed:
            with self.subTest(evidence=evidence):
                receipt = self.evaluate_unbound(
                    concurrencyEvidence=stale_capacity,
                    fallbackSeats=evidence,
                )
                self.assertEqual(
                    receipt["productionUnboundRepairAdmission"]["maxConcurrent"], 1
                )

    def test_zero_live_seats_stays_at_floor(self):
        receipt = self.evaluate_unbound(
            fallbackSeats=fallback_seat_signal(False, False)
        )
        self.assertEqual(
            receipt["productionUnboundRepairAdmission"]["maxConcurrent"], 1
        )

    def test_codex_capacity_evidence_never_caps_fallback_repair(self):
        stale_capacity = {
            "schema": "gem-concurrency-evidence/v1",
            "accepted": False,
            "reason": "capacity-evidence-missing-malformed-or-stale",
        }
        receipt = self.evaluate_unbound(
            concurrencyEvidence=stale_capacity,
            fallbackSeats=fallback_seat_signal(True, True),
        )
        self.assertFalse(receipt["concurrency"]["gem"]["evidenceAccepted"])
        self.assertEqual(
            receipt["productionUnboundRepairAdmission"]["maxConcurrent"], 8
        )
        self.assertTrue(receipt["productionUnboundRepairAdmission"]["allowed"])
        self.assertFalse(
            receipt["productionUnboundRepairAdmission"]["deploymentsAllowed"]
        )

    def test_unbound_repair_concurrency_bounds(self):
        cases = [
            (-1, 1),
            (0, 1),
            (1, 4),
            (2, 8),
            (10, 40),
            (99, 40),
            (None, 1),
            ("4", 1),
            (True, 1),
        ]
        for available, expected in cases:
            with self.subTest(available=available):
                self.assertEqual(
                    MODULE.unbound_repair_concurrency({"availableSeats": available}),
                    expected,
                )

    def test_observe_fallback_seats_missing_registry_is_unavailable(self):
        with tempfile.TemporaryDirectory() as tmp:
            receipt = MODULE.observe_fallback_seats(
                MODULE.utc_now(),
                registry_path=pathlib.Path(tmp) / "missing.json",
            )
        self.assertEqual(receipt["schema"], MODULE.FALLBACK_SEAT_SCHEMA)
        self.assertEqual(receipt["availableSeats"], 0)
        self.assertEqual(receipt["reason"], "model-registry-missing")

    def test_observe_fallback_seats_probes_registry_providers(self):
        registry = {
            "models": [
                {
                    "provider": "grok",
                    "model": "grok-4.6",
                    "executable_default": "grok",
                    "probe_argv": ["{executable}", "models"],
                    "probe_forbidden_patterns": ["not authenticated"],
                },
                {
                    "provider": "kimi",
                    "model": "kimi-code/k3",
                    "executable_env": "GEM_KIMI_EXECUTABLE",
                    "executable_default": "kimi",
                    "probe_argv": ["{executable}", "provider", "list", "--json"],
                    "probe_mode": "json-model-key",
                },
            ]
        }
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "model-registry.json"
            path.write_text(json.dumps(registry), encoding="utf-8")

            def fake_run(argv, **_kwargs):
                if "provider" in argv:
                    return subprocess.CompletedProcess(
                        argv,
                        0,
                        stdout=json.dumps({"models": {"kimi-code/k3": {}}}).encode(),
                        stderr=b"",
                    )
                return subprocess.CompletedProcess(
                    argv, 0, stdout=b"grok-4.6\n", stderr=b""
                )

            with (
                mock.patch.object(
                    MODULE, "_resolve_seat_executable", return_value="/bin/true"
                ),
                mock.patch.object(MODULE.subprocess, "run", side_effect=fake_run),
            ):
                receipt = MODULE.observe_fallback_seats(
                    MODULE.utc_now(), registry_path=path
                )
        self.assertEqual(receipt["availableSeats"], 2)
        self.assertTrue(receipt["providers"]["grok"]["available"])
        self.assertTrue(receipt["providers"]["kimi"]["available"])

    def test_observe_fallback_seats_marks_auth_and_quota_failures_unavailable(self):
        registry = {
            "models": [
                {
                    "provider": "grok",
                    "model": "grok-4.6",
                    "executable_default": "grok",
                    "probe_argv": ["{executable}", "models"],
                    "probe_forbidden_patterns": ["not authenticated"],
                },
                {
                    "provider": "kimi",
                    "model": "kimi-code/k3",
                    "executable_default": "kimi",
                    "probe_argv": ["{executable}", "provider", "list", "--json"],
                    "probe_mode": "json-model-key",
                },
            ]
        }
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "model-registry.json"
            path.write_text(json.dumps(registry), encoding="utf-8")

            def fake_run(argv, **_kwargs):
                if "provider" in argv:
                    return subprocess.CompletedProcess(
                        argv, 0, stdout=b"error: 429 too many requests", stderr=b""
                    )
                return subprocess.CompletedProcess(
                    argv, 0, stdout=b"not authenticated", stderr=b""
                )

            with (
                mock.patch.object(
                    MODULE, "_resolve_seat_executable", return_value="/bin/true"
                ),
                mock.patch.object(MODULE.subprocess, "run", side_effect=fake_run),
            ):
                receipt = MODULE.observe_fallback_seats(
                    MODULE.utc_now(), registry_path=path
                )
        self.assertEqual(receipt["availableSeats"], 0)
        self.assertEqual(
            receipt["providers"]["grok"]["reason"], "auth-or-runtime-failed"
        )
        self.assertEqual(
            receipt["providers"]["kimi"]["reason"], "pool-quota-exhausted"
        )


class FallbackSeatPathTests(unittest.TestCase):
    """JOV-5913 remediation: direct coverage for the seat-probe helper paths.

    The evaluate()-level tests mock observe_fallback_seats, so the probe
    helpers' own fail-closed branches need direct unit coverage to hold the
    structural lane's 84% coverage floor on gem-priority-gate.py.
    """

    def test_probe_timeout_env_variants(self):
        cases = [
            ("bogus", MODULE.DEFAULT_FALLBACK_PROBE_TIMEOUT_SECONDS),
            ("-5", MODULE.DEFAULT_FALLBACK_PROBE_TIMEOUT_SECONDS),
            ("0", MODULE.DEFAULT_FALLBACK_PROBE_TIMEOUT_SECONDS),
            ("99", MODULE.MAX_FALLBACK_PROBE_TIMEOUT_SECONDS),
            ("11.5", 11.5),
        ]
        for env_value, expected in cases:
            with self.subTest(env_value=env_value):
                with mock.patch.dict(
                    os.environ, {"GEM_FALLBACK_PROBE_TIMEOUT_SECONDS": env_value}
                ):
                    self.assertEqual(MODULE._fallback_probe_timeout(), expected)

    def test_registry_path_prefers_explicit_path(self):
        with tempfile.TemporaryDirectory() as tmp:
            explicit = pathlib.Path(tmp) / "explicit.json"
            explicit.write_text("{}", encoding="utf-8")
            self.assertIs(MODULE._fallback_registry_path(explicit), explicit)
            self.assertIsNone(
                MODULE._fallback_registry_path(pathlib.Path(tmp) / "missing.json")
            )

    def test_registry_path_env_variants(self):
        with tempfile.TemporaryDirectory() as tmp:
            env_file = pathlib.Path(tmp) / "env-registry.json"
            env_file.write_text(json.dumps({"models": []}), encoding="utf-8")
            with mock.patch.dict(os.environ, {"GEM_MODEL_REGISTRY": str(env_file)}):
                self.assertEqual(MODULE._fallback_registry_path(None), env_file)
                self.assertIsNone(
                    MODULE._fallback_registry_path(pathlib.Path(tmp) / "none")
                )

    def test_registry_path_scans_default_candidates(self):
        with tempfile.TemporaryDirectory() as tmp:
            with mock.patch.dict(os.environ) as env:
                env.pop("GEM_MODEL_REGISTRY", None)
                # Keep the host's installed Symphony bundle out of the scan so
                # the assertion is hermetic on machines that have it deployed.
                with mock.patch.object(
                    pathlib.Path, "home", return_value=pathlib.Path(tmp)
                ):
                    found = MODULE._fallback_registry_path(None)
        script_dir = pathlib.Path(MODULE.__file__).resolve().parent
        expected = script_dir / "config" / "model-registry.json"
        if expected.is_file():
            # _fallback_registry_path rebuilds the candidate Path, so equality
            # (not identity) is the contract when the default registry exists.
            self.assertEqual(found, expected)
        else:
            self.assertIsNone(found)

    def test_resolve_seat_executable_env_precedence(self):
        with tempfile.TemporaryDirectory() as tmp:
            binary = pathlib.Path(tmp) / "kimi-cli"
            binary.write_text("#!/bin/sh\n", encoding="utf-8")
            binary.chmod(0o755)
            model = {
                "provider": "kimi",
                "model": "kimi-code/k3",
                "executable_env": "GEM_KIMI_EXECUTABLE",
                "executable_default": "kimi-from-path",
            }
            with mock.patch.dict(
                os.environ, {"GEM_KIMI_EXECUTABLE": str(binary)}
            ):
                self.assertEqual(
                    MODULE._resolve_seat_executable(model), str(binary)
                )

    def test_resolve_seat_executable_grok_alias_and_defaults(self):
        with tempfile.TemporaryDirectory() as tmp:
            alias = pathlib.Path(tmp) / "grok-alias"
            alias.write_text("#!/bin/sh\n", encoding="utf-8")
            alias.chmod(0o755)
            model = {"provider": "grok", "model": "grok-4.6"}
            with mock.patch.dict(os.environ, {"GEM_GROK_BIN": str(alias)}):
                self.assertEqual(MODULE._resolve_seat_executable(model), str(alias))
            with mock.patch.dict(os.environ, {"GEM_GROK_BIN": ""}), \
                    mock.patch.object(MODULE.Path, "home", return_value=pathlib.Path(tmp)):
                self.assertIsNone(MODULE._resolve_seat_executable(model))
                installed = pathlib.Path(tmp) / ".local/bin/grok"
                installed.parent.mkdir(parents=True)
                installed.write_text("#!/bin/sh\n", encoding="utf-8")
                installed.chmod(0o755)
                self.assertEqual(MODULE._resolve_seat_executable(model), str(installed))

    def test_resolve_seat_executable_rejects_non_executable(self):
        with tempfile.TemporaryDirectory() as tmp:
            not_exec = pathlib.Path(tmp) / "kimi-noexec"
            not_exec.write_text("#!/bin/sh\n", encoding="utf-8")
            not_exec.chmod(0o644)
            model = {
                "provider": "kimi",
                "model": "kimi-code/k3",
                "executable_env": "GEM_KIMI_EXECUTABLE",
            }
            with mock.patch.dict(
                os.environ, {"GEM_KIMI_EXECUTABLE": str(not_exec)}
            ):
                self.assertIsNone(MODULE._resolve_seat_executable(model))

    def test_probe_fallback_seat_rejects_undefined_probe(self):
        model = {
            "provider": "kimi",
            "model": "kimi-code/k3",
            "executable_default": "kimi",
            "probe_argv": [],
        }
        with mock.patch.object(
            MODULE, "_resolve_seat_executable", return_value="/bin/true"
        ):
            self.assertEqual(
                MODULE._probe_fallback_seat(model, 1.0), (False, "probe-undefined")
            )
            model_mixed = {
                "provider": "kimi",
                "model": "kimi-code/k3",
                "executable_default": "kimi",
                "probe_argv": ["ok", 3],
            }
            self.assertEqual(
                MODULE._probe_fallback_seat(model_mixed, 1.0),
                (False, "probe-undefined"),
            )

    def test_probe_fallback_seat_handles_subprocess_failures(self):
        model = {
            "provider": "kimi",
            "model": "kimi-code/k3",
            "executable_default": "kimi",
            "probe_argv": ["{executable}", "provider", "list", "--json"],
        }
        with mock.patch.object(
            MODULE, "_resolve_seat_executable", return_value="/bin/true"
        ):
            with mock.patch.object(
                MODULE.subprocess,
                "run",
                side_effect=subprocess.TimeoutExpired(cmd="probe", timeout=0.1),
            ):
                self.assertEqual(
                    MODULE._probe_fallback_seat(model, 1.0), (False, "probe-failed")
                )

    def test_probe_fallback_seat_reports_nonzero_exit(self):
        model = {
            "provider": "kimi",
            "model": "kimi-code/k3",
            "executable_default": "kimi",
            "probe_argv": ["{executable}", "provider", "list", "--json"],
        }
        with mock.patch.object(
            MODULE, "_resolve_seat_executable", return_value="/bin/true"
        ):
            with mock.patch.object(
                MODULE.subprocess,
                "run",
                return_value=subprocess.CompletedProcess(
                    [], 3, stdout=b"", stderr=b"boom"
                ),
            ):
                self.assertEqual(
                    MODULE._probe_fallback_seat(model, 1.0), (False, "probe-failed")
                )

    def test_probe_fallback_seat_rejects_invalid_json_payloads(self):
        model = {
            "provider": "kimi",
            "model": "kimi-code/k3",
            "executable_default": "kimi",
            "probe_mode": "json-model-key",
            "probe_argv": ["{executable}", "provider", "list", "--json"],
        }
        with mock.patch.object(
            MODULE, "_resolve_seat_executable", return_value="/bin/true"
        ):
            with mock.patch.object(
                MODULE.subprocess,
                "run",
                return_value=subprocess.CompletedProcess(
                    [], 0, stdout=b"not-json", stderr=b""
                ),
            ):
                self.assertEqual(
                    MODULE._probe_fallback_seat(model, 1.0),
                    (False, "probe-invalid-json"),
                )

    def test_probe_fallback_seat_reports_model_unlisted(self):
        model = {
            "provider": "kimi",
            "model": "kimi-code/k3",
            "executable_default": "kimi",
            "probe_mode": "json-model-key",
            "probe_argv": ["{executable}", "provider", "list", "--json"],
        }
        with mock.patch.object(
            MODULE, "_resolve_seat_executable", return_value="/bin/true"
        ):
            with mock.patch.object(
                MODULE.subprocess,
                "run",
                return_value=subprocess.CompletedProcess(
                    [], 0, stdout=json.dumps({"models": {}}).encode(), stderr=b""
                ),
            ):
                self.assertEqual(
                    MODULE._probe_fallback_seat(model, 1.0),
                    (False, "model-unlisted"),
                )

    def test_observe_fallback_seats_isolates_probe_crashes(self):
        registry = {
            "models": [
                {
                    "provider": "grok",
                    "model": "grok-4.6",
                    "probe_argv": ["{executable}", "models"],
                },
                {
                    "provider": "kimi",
                    "model": "kimi-code/k3",
                    "probe_argv": ["{executable}", "provider", "list", "--json"],
                },
            ]
        }
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "model-registry.json"
            path.write_text(json.dumps(registry), encoding="utf-8")
            with mock.patch.object(
                MODULE,
                "_probe_fallback_seat",
                side_effect=RuntimeError("probe crashed"),
            ):
                receipt = MODULE.observe_fallback_seats(
                    MODULE.utc_now(), registry_path=path
                )
        self.assertEqual(receipt["availableSeats"], 0)
        self.assertTrue(
            all(
                entry["reason"] == "probe-error"
                for entry in receipt["providers"].values()
            )
        )

    def test_normalize_fallback_seats_fails_closed(self):
        self.assertEqual(
            MODULE.normalize_fallback_seats("nope"),
            MODULE._unavailable_fallback_seats("fallback-seat-evidence-unavailable"),
        )
        self.assertEqual(
            MODULE.normalize_fallback_seats(
                {"schema": MODULE.FALLBACK_SEAT_SCHEMA}
            ),
            MODULE._unavailable_fallback_seats("fallback-seat-evidence-malformed"),
        )
        self.assertEqual(
            MODULE.normalize_fallback_seats(
                {"schema": MODULE.FALLBACK_SEAT_SCHEMA, "providers": []}
            ),
            MODULE._unavailable_fallback_seats("fallback-seat-evidence-malformed"),
        )

    def test_normalize_fallback_seats_keeps_observed_at(self):
        normalized = MODULE.normalize_fallback_seats(
            {
                "schema": MODULE.FALLBACK_SEAT_SCHEMA,
                "observedAt": "2026-09-11T00:00:00Z",
                "providers": {
                    "grok": {"available": True, "reason": "ready"},
                    "kimi": {"available": False, "reason": "probe-failed"},
                },
            }
        )
        self.assertEqual(normalized["availableSeats"], 1)
        self.assertEqual(normalized["observedAt"], "2026-09-11T00:00:00Z")

    def test_unbound_repair_slots_fallbacks(self):
        seats = MODULE.normalize_fallback_seats(
            {
                "schema": MODULE.FALLBACK_SEAT_SCHEMA,
                "providers": {
                    "grok": {"available": True, "reason": "ready"},
                    "kimi": {"available": True, "reason": "ready"},
                },
            }
        )
        self.assertEqual(MODULE.unbound_repair_slots(seats, 3), 8)
        self.assertEqual(MODULE.unbound_repair_slots({"schema": "other"}, 3), 3)
        self.assertEqual(MODULE.unbound_repair_slots({"schema": "other"}, 0), 1)


class PersistedRefreshTests(unittest.TestCase):
    def test_refresh_persists_canonical_receipt_atomically(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            exit_code, stdout, _stderr = run_main(
                [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"]
            )

            self.assertEqual(exit_code, 0)
            persisted = json.loads((state_dir / "latest.json").read_text(encoding="utf-8"))
            printed = json.loads(stdout)
            self.assertEqual(persisted, printed)
            self.assertEqual(persisted["schema"], "jovie-fleet-gate/v1")
            self.assertEqual(persisted["state"], "GREEN")
            # Refreshing the receipt must never turn this script into a second
            # promotion mutator: the native merge queue stays the sole authority.
            self.assertFalse(persisted["ownership"]["directGemPickup"])
            self.assertFalse(persisted["isolatedPromotionAdmission"]["deploymentsAllowed"])
            # The atomic write leaves no temporary sibling behind.
            self.assertFalse((state_dir / "latest.json.tmp").exists())

    def test_refresh_repairs_a_stale_receipt_and_alarms(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            state_dir.mkdir(parents=True)
            stale_at = MODULE.utc_now() - MODULE.RECEIPT_STALE_AFTER - MODULE.timedelta(hours=16)
            (state_dir / "latest.json").write_text(
                json.dumps({"schema": MODULE.SCHEMA, "observedAt": MODULE.isoformat(stale_at)}),
                encoding="utf-8",
            )

            exit_code, _stdout, stderr = run_main(
                [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"]
            )

            self.assertEqual(exit_code, 0)
            self.assertIn("stale", stderr)
            persisted = json.loads((state_dir / "latest.json").read_text(encoding="utf-8"))
            repaired_at = MODULE.parse_time(persisted["observedAt"])
            self.assertIsNotNone(repaired_at)
            self.assertLess(MODULE.utc_now() - repaired_at, MODULE.RECEIPT_STALE_AFTER)

    def test_dry_run_never_persists(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            exit_code, stdout, _stderr = run_main(
                [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet", "--dry-run"]
            )

            self.assertEqual(exit_code, 0)
            self.assertEqual(json.loads(stdout)["state"], "GREEN")
            self.assertFalse((state_dir / "latest.json").exists())

    def test_evaluate_json_never_persists(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            exit_code, _stdout, _stderr = run_main(
                [
                    str(GATE),
                    "--state-dir",
                    str(state_dir),
                    "--consumer",
                    "fleet",
                    "--evaluate-json",
                    json.dumps(GREEN_SIGNALS),
                ]
            )

            self.assertEqual(exit_code, 0)
            self.assertFalse((state_dir / "latest.json").exists())

    def test_readback_mismatch_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "gate"
            state_dir.mkdir()
            (state_dir / "latest.json").write_text(
                json.dumps({"schema": "other/v9", "observedAt": "elsewhere"}),
                encoding="utf-8",
            )
            with self.assertRaises(ValueError):
                MODULE.verify_persisted_receipt(state_dir, {"observedAt": MODULE.isoformat(MODULE.utc_now())})


class LivePersistFenceTests(unittest.TestCase):
    def seed_last_good(self, state_dir: pathlib.Path) -> dict[str, object]:
        state_dir.mkdir(parents=True, exist_ok=True)
        observed = MODULE.utc_now() - MODULE.timedelta(minutes=1)
        observed_at = MODULE.isoformat(observed)
        signals = dict(GREEN_SIGNALS)
        signals["concurrencyEvidence"] = capacity_evidence(observed_at=observed_at)
        signals["independentReview"] = {
            **GREEN_SIGNALS["independentReview"],
            "observedAt": observed_at,
        }
        last_good = MODULE.evaluate(signals, observed_at)
        (state_dir / "latest.json").write_text(
            json.dumps(last_good, indent=2, sort_keys=True) + "\n", encoding="utf-8"
        )
        return last_good

    def read_latest(self, state_dir: pathlib.Path) -> dict[str, object]:
        return json.loads((state_dir / "latest.json").read_text(encoding="utf-8"))

    def test_placeholder_closure_health_does_not_replace_latest_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            last_good = self.seed_last_good(state_dir)
            signals = dict(GREEN_SIGNALS)
            signals.pop("closureHealth")

            exit_code, stdout, stderr = run_main(
                [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"],
                signals=signals,
            )

            printed = json.loads(stdout)
            self.assertEqual(exit_code, 0)
            self.assertIn(MODULE.CLOSURE_HEALTH_PLACEHOLDER_REASON, printed["closureAdmission"]["reasons"])
            self.assertIn(MODULE.LIVE_PERSIST_WRITER, stderr)
            self.assertIn(MODULE.CLOSURE_HEALTH_PLACEHOLDER_REASON, stderr)
            self.assertEqual(self.read_latest(state_dir), last_good)
            self.assertEqual(
                self.read_latest(state_dir)["concurrency"]["gem"]["maxConcurrent"],
                last_good["concurrency"]["gem"]["maxConcurrent"],
            )

    def test_failed_evaluation_keeps_the_prior_valid_receipt(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            last_good = self.seed_last_good(state_dir)
            with mock.patch.object(
                MODULE, "evaluate", side_effect=ValueError("observe failed")
            ):
                exit_code, stdout, _stderr = run_main(
                    [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"]
                )

            printed = json.loads(stdout)
            self.assertEqual(exit_code, 2)
            self.assertEqual(
                {reason["code"] for reason in printed["reasons"]},
                {MODULE.GATE_EVALUATION_FAILED_REASON},
            )
            self.assertEqual(printed["concurrency"]["gem"]["maxConcurrent"], 0)
            self.assertEqual(self.read_latest(state_dir), last_good)
            self.assertNotEqual(
                last_good["concurrency"]["gem"]["maxConcurrent"],
                0,
            )

    def test_failed_evaluation_receipt_is_not_persistable(self):
        receipt = MODULE.failed_evaluation_receipt(ValueError("observe failed"))
        reason = MODULE.live_persist_rejection_reason(receipt)
        self.assertIsNotNone(reason)
        self.assertIn(MODULE.LIVE_PERSIST_WRITER, reason)
        self.assertIn("exact source/main identity", reason)

    def persistable_receipt(self) -> dict[str, object]:
        return MODULE.evaluate(dict(GREEN_SIGNALS), MODULE.isoformat(MODULE.utc_now()))

    def test_live_persist_rejection_reason_covers_malformed_shapes(self):
        persistable = self.persistable_receipt()
        self.assertIsNone(MODULE.live_persist_rejection_reason(persistable))

        self.assertIn("malformed receipt schema", MODULE.live_persist_rejection_reason({"schema": "other"}))
        self.assertIn(
            "typed observedAt",
            MODULE.live_persist_rejection_reason({"schema": MODULE.SCHEMA}),
        )
        self.assertIn(
            "typed signals",
            MODULE.live_persist_rejection_reason(
                {"schema": MODULE.SCHEMA, "observedAt": persistable["observedAt"]}
            ),
        )

        missing_closure = dict(persistable)
        missing_closure["signals"] = {**persistable["signals"], "closureHealth": None}
        self.assertIn("typed closure-health", MODULE.live_persist_rejection_reason(missing_closure))

        wrong_authority = dict(persistable)
        wrong_authority["signals"] = {
            **persistable["signals"],
            "closureHealth": {**persistable["signals"]["closureHealth"], "authority": "Other"},
        }
        self.assertIn("closure-health authority", MODULE.live_persist_rejection_reason(wrong_authority))

        untyped_status = dict(persistable)
        untyped_status["signals"] = {
            **persistable["signals"],
            "closureHealth": {**persistable["signals"]["closureHealth"], "status": "unknown"},
        }
        self.assertIn("untyped closure-health status", MODULE.live_persist_rejection_reason(untyped_status))

        failed = dict(persistable)
        failed["reasons"] = [{"code": MODULE.GATE_EVALUATION_FAILED_REASON}]
        failed["signals"] = {
            **persistable["signals"],
            "closureHealth": {
                **persistable["signals"]["closureHealth"],
                "reasons": [MODULE.GATE_EVALUATION_FAILED_REASON],
            },
        }
        failed["closureAdmission"] = {
            **persistable["closureAdmission"],
            "reasons": [MODULE.GATE_EVALUATION_FAILED_REASON],
        }
        self.assertIn(MODULE.GATE_EVALUATION_FAILED_REASON, MODULE.live_persist_rejection_reason(failed))

        no_work = dict(persistable)
        no_work["workAdmission"] = {"activities": []}
        self.assertIn("typed workAdmission", MODULE.live_persist_rejection_reason(no_work))

        codes = MODULE._receipt_reason_codes(
            {
                "reasons": ["plain", {"code": "typed"}, {"no": "code"}, 3],
                "signals": {"closureHealth": {"reasons": ["from-closure", 1]}},
                "closureAdmission": {"reasons": ["from-admission", {"code": "ignored"}]},
            }
        )
        self.assertEqual(codes, {"plain", "typed", "from-closure", "from-admission"})

    def test_typed_red_closure_still_persists(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            self.seed_last_good(state_dir)
            signals = dict(GREEN_SIGNALS)
            signals["closureHealth"] = {
                **GREEN_SIGNALS["closureHealth"],
                "status": "red",
                "newIssueIntakeAllowed": True,
                "reasons": [
                    "expired-held-prs",
                    "internally-repairable-prs-open",
                ],
            }

            exit_code, stdout, _stderr = run_main(
                [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"],
                signals=signals,
            )

            persisted = self.read_latest(state_dir)
            printed = json.loads(stdout)
            self.assertEqual(exit_code, 0)
            self.assertEqual(persisted, printed)
            self.assertEqual(
                persisted["signals"]["closureHealth"]["reasons"],
                ["expired-held-prs", "internally-repairable-prs-open"],
            )
            self.assertIsNone(MODULE.live_persist_rejection_reason(persisted))

    def test_allow_override_skips_write_but_still_emits_receipt(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            last_good = self.seed_last_good(state_dir)
            with mock.patch.dict(
                os.environ, {MODULE.LIVE_PERSIST_ALLOW_ENV: "1"}, clear=False
            ):
                exit_code, stdout, stderr = run_main(
                    [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"]
                )

            printed = json.loads(stdout)
            self.assertEqual(exit_code, 0)
            self.assertEqual(printed["state"], "GREEN")
            self.assertIn(MODULE.LIVE_PERSIST_ALLOW_ENV, stderr)
            self.assertIn("refuse-closed", stderr)
            self.assertIn(MODULE.LIVE_PERSIST_WRITER, stderr)
            self.assertEqual(self.read_latest(state_dir), last_good)

    def test_allow_override_cannot_enable_placeholder_persist(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            last_good = self.seed_last_good(state_dir)
            signals = dict(GREEN_SIGNALS)
            signals.pop("closureHealth")
            with mock.patch.dict(
                os.environ, {MODULE.LIVE_PERSIST_ALLOW_ENV: "true"}, clear=False
            ):
                exit_code, stdout, stderr = run_main(
                    [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"],
                    signals=signals,
                )

            printed = json.loads(stdout)
            self.assertIn(exit_code, (0, 2))
            self.assertTrue(printed)
            self.assertIn("refuse-closed", stderr)
            self.assertEqual(self.read_latest(state_dir), last_good)

    def test_allow_zero_does_not_block_typed_persist(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            with mock.patch.dict(
                os.environ, {MODULE.LIVE_PERSIST_ALLOW_ENV: "0"}, clear=False
            ):
                exit_code, stdout, _stderr = run_main(
                    [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"]
                )

            persisted = self.read_latest(state_dir)
            self.assertEqual(exit_code, 0)
            self.assertEqual(persisted, json.loads(stdout))
            self.assertEqual(persisted["state"], "GREEN")

    def test_dry_run_with_override_still_never_persists(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            with mock.patch.dict(
                os.environ, {MODULE.LIVE_PERSIST_ALLOW_ENV: "1"}, clear=False
            ):
                exit_code, stdout, _stderr = run_main(
                    [
                        str(GATE),
                        "--state-dir",
                        str(state_dir),
                        "--consumer",
                        "fleet",
                        "--dry-run",
                    ]
                )

            self.assertEqual(exit_code, 0)
            self.assertEqual(json.loads(stdout)["state"], "GREEN")
            self.assertFalse((state_dir / "latest.json").exists())


class LaggingConcurrencyRemintTests(unittest.TestCase):
    """JOV-6461: remint latest.json when evidence is approved and gate is max0."""

    def persistable_max0(self, observed_at: str, *, reason: str) -> dict[str, object]:
        signals = dict(GREEN_SIGNALS)
        signals["concurrencyEvidence"] = {
            "schema": MODULE.CONCURRENCY_SCHEMA,
            "accepted": False,
            "reason": reason,
        }
        receipt = MODULE.evaluate(signals, observed_at)
        receipt["signals"]["concurrencyEvidence"]["reason"] = reason
        receipt["concurrency"]["gem"]["reason"] = reason
        self.assertEqual(receipt["concurrency"]["gem"]["maxConcurrent"], 0)
        self.assertFalse(receipt["concurrency"]["gem"]["evidenceAccepted"])
        self.assertIsNone(MODULE.live_persist_rejection_reason(receipt))
        return receipt

    def write_latest(self, state_dir: pathlib.Path, receipt: dict[str, object]) -> None:
        state_dir.mkdir(parents=True, exist_ok=True)
        (state_dir / "latest.json").write_text(
            json.dumps(receipt, indent=2, sort_keys=True) + "\n", encoding="utf-8"
        )

    def read_latest(self, state_dir: pathlib.Path) -> dict[str, object]:
        return json.loads((state_dir / "latest.json").read_text(encoding="utf-8"))

    def test_predicates_detect_flap_class_and_ignore_unrelated_closes(self):
        now = MODULE.isoformat(MODULE.utc_now())
        approved = MODULE.evaluate(dict(GREEN_SIGNALS), now)
        flap_max0 = self.persistable_max0(
            now, reason="capacity-evidence-trust-context-unavailable"
        )
        stale_max0 = self.persistable_max0(
            now, reason="capacity-evidence-stale-or-future"
        )
        self.assertEqual(MODULE.approved_dispatch_concurrency(approved), 4)
        self.assertIsNone(MODULE.approved_dispatch_concurrency(flap_max0))
        self.assertTrue(MODULE.should_remint_lagging_zero_concurrency(approved, flap_max0))
        self.assertFalse(MODULE.should_remint_lagging_zero_concurrency(flap_max0, approved))
        self.assertTrue(MODULE.should_preserve_approved_concurrency(flap_max0, approved))
        self.assertFalse(MODULE.should_preserve_approved_concurrency(stale_max0, approved))
        self.assertFalse(MODULE.should_preserve_approved_concurrency(approved, flap_max0))

    def test_flap_era_max0_remints_when_capacity_is_already_approved(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            flap_at = MODULE.isoformat(MODULE.utc_now() - MODULE.timedelta(minutes=1))
            self.write_latest(
                state_dir,
                self.persistable_max0(
                    flap_at, reason="capacity-evidence-trust-context-unavailable"
                ),
            )

            exit_code, stdout, stderr = run_main(
                [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"]
            )

            printed = json.loads(stdout)
            persisted = self.read_latest(state_dir)
            self.assertEqual(exit_code, 0)
            self.assertEqual(persisted, printed)
            self.assertEqual(persisted["concurrency"]["gem"]["maxConcurrent"], 4)
            self.assertTrue(persisted["concurrency"]["gem"]["evidenceAccepted"])
            self.assertIn("reminted lagging maxConcurrent=0 to 4", stderr)

    def test_future_observed_max0_still_remints_after_clock_flap(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            future = MODULE.isoformat(MODULE.utc_now() + MODULE.timedelta(minutes=5))
            self.write_latest(
                state_dir,
                self.persistable_max0(
                    future, reason="capacity-evidence-trust-context-unavailable"
                ),
            )

            exit_code, stdout, stderr = run_main(
                [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"]
            )

            persisted = self.read_latest(state_dir)
            printed = json.loads(stdout)
            self.assertEqual(exit_code, 0)
            self.assertEqual(persisted, printed)
            self.assertEqual(persisted["concurrency"]["gem"]["maxConcurrent"], 4)
            self.assertTrue(persisted["concurrency"]["gem"]["evidenceAccepted"])
            self.assertNotEqual(persisted["observedAt"], future)
            self.assertIn("reminted lagging maxConcurrent=0 to 4", stderr)

    def test_allow_override_does_not_block_flap_class_remint(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            self.write_latest(
                state_dir,
                self.persistable_max0(
                    MODULE.isoformat(MODULE.utc_now() - MODULE.timedelta(minutes=1)),
                    reason="capacity-evidence-trust-context-unavailable",
                ),
            )
            with mock.patch.dict(
                os.environ, {MODULE.LIVE_PERSIST_ALLOW_ENV: "1"}, clear=False
            ):
                exit_code, stdout, stderr = run_main(
                    [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"]
                )

            persisted = self.read_latest(state_dir)
            printed = json.loads(stdout)
            self.assertEqual(exit_code, 0)
            self.assertEqual(persisted, printed)
            self.assertEqual(persisted["concurrency"]["gem"]["maxConcurrent"], 4)
            self.assertIn("reminted lagging maxConcurrent=0 to 4", stderr)

    def approved_receipt(self, observed) -> dict[str, object]:
        observed_at = MODULE.isoformat(observed)
        signals = dict(GREEN_SIGNALS)
        signals["concurrencyEvidence"] = capacity_evidence(observed_at=observed_at)
        signals["independentReview"] = {
            **GREEN_SIGNALS["independentReview"],
            "observedAt": observed_at,
        }
        receipt = MODULE.evaluate(signals, observed_at)
        self.assertEqual(MODULE.approved_dispatch_concurrency(receipt), 4)
        return receipt

    def test_flap_close_persists_current_observation_without_granting_dispatch(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            now = MODULE.utc_now()
            last_good = self.approved_receipt(now - MODULE.timedelta(hours=2))
            MODULE.write_receipt(last_good, state_dir)
            seeded = self.read_latest(state_dir)
            live = self.persistable_max0(
                MODULE.isoformat(now),
                reason="capacity-evidence-trust-context-unavailable",
            )
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                returned = MODULE.persist_live_receipt(live, state_dir, now)

            persisted = self.read_latest(state_dir)
            self.assertEqual(persisted, returned)
            self.assertEqual(persisted["observedAt"], live["observedAt"])
            self.assertNotEqual(persisted["observedAt"], seeded["observedAt"])
            self.assertEqual(persisted["signals"], live["signals"])
            self.assertEqual(persisted["workAdmission"], live["workAdmission"])
            self.assertEqual(persisted["remediationAdmission"], live["remediationAdmission"])
            self.assertEqual(persisted["concurrency"]["gem"]["approvedCapacityTarget"], 4)
            self.assertEqual(returned["promotionMode"], live["promotionMode"])
            self.assertEqual(returned["state"], live["state"])
            self.assertEqual(
                returned["promotionAdmission"]["allowed"],
                live["promotionAdmission"]["allowed"],
            )
            self.assertEqual(returned["concurrency"]["gem"]["maxConcurrent"], 4)
            self.assertFalse(returned["concurrency"]["gem"]["evidenceAccepted"])
            self.assertFalse(returned["concurrency"]["gem"]["newMutationAllowed"])
            self.assertFalse(persisted["concurrency"]["gem"]["evidenceAccepted"])
            self.assertIn("publishing current flap-closed admissions", stderr.getvalue())
            # A second timer cycle stays fresh and cannot treat the remembered
            # target as approved capacity. Actual new proof can restore seats.
            next_time = now + MODULE.timedelta(minutes=1)
            next_live = self.persistable_max0(MODULE.isoformat(next_time),
                reason="capacity-evidence-trust-context-unavailable")
            second = MODULE.persist_live_receipt(next_live, state_dir, next_time)
            self.assertEqual(self.read_latest(state_dir), second)
            self.assertEqual(second["observedAt"], next_live["observedAt"])
            self.assertFalse(second["concurrency"]["gem"]["newMutationAllowed"])
            self.assertFalse(second["concurrency"]["gem"]["evidenceAccepted"])
            self.assertEqual(second["concurrency"]["gem"]["approvedCapacityTarget"], 4)
            healthy_time = next_time + MODULE.timedelta(minutes=1)
            healthy = self.approved_receipt(healthy_time)
            restored = MODULE.persist_live_receipt(healthy, state_dir, healthy_time)
            self.assertEqual(self.read_latest(state_dir), restored)
            self.assertEqual(restored["observedAt"], healthy["observedAt"])
            self.assertTrue(restored["concurrency"]["gem"]["evidenceAccepted"])

    def test_flap_close_does_not_print_stale_hold_intake_as_promotion_authority(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            now = MODULE.utc_now()
            observed_at = MODULE.isoformat(now - MODULE.timedelta(minutes=1))
            amber_signals = dict(GREEN_SIGNALS)
            amber_signals["production"] = {
                "status": "green",
                "deployedSha": "b" * 40,
            }
            amber_signals["controller"] = {
                "status": "failed",
                "error": "controller-observation-failed: Connection refused",
            }
            amber_signals["concurrencyEvidence"] = capacity_evidence(
                observed_at=observed_at
            )
            amber_signals["independentReview"] = {
                **GREEN_SIGNALS["independentReview"],
                "observedAt": observed_at,
            }
            last_hold = MODULE.evaluate(amber_signals, observed_at)
            self.assertEqual(last_hold["promotionMode"], "hold-intake")
            self.assertEqual(MODULE.approved_dispatch_concurrency(last_hold), 4)
            MODULE.write_receipt(last_hold, state_dir)
            live = self.persistable_max0(
                MODULE.isoformat(now),
                reason="capacity-evidence-trust-context-unavailable",
            )
            self.assertEqual(live["state"], "GREEN")
            self.assertTrue(live["promotionAdmission"]["allowed"])
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                returned = MODULE.persist_live_receipt(live, state_dir, now)

            persisted = self.read_latest(state_dir)
            self.assertEqual(persisted, returned)
            self.assertEqual(persisted["observedAt"], live["observedAt"])
            self.assertEqual(returned["state"], "GREEN")
            self.assertEqual(returned["promotionMode"], "normal")
            self.assertTrue(returned["promotionAdmission"]["allowed"])
            self.assertEqual(returned["concurrency"]["gem"]["maxConcurrent"], 4)
            self.assertFalse(returned["concurrency"]["gem"]["newMutationAllowed"])
            self.assertIn("publishing current flap-closed admissions", stderr.getvalue())

    def test_genuine_stale_evidence_still_persists_max0(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            last_good = self.approved_receipt(
                MODULE.utc_now() - MODULE.timedelta(minutes=1)
            )
            self.write_latest(state_dir, last_good)
            stale = MODULE.isoformat(MODULE.utc_now() - MODULE.timedelta(days=2))
            signals = dict(GREEN_SIGNALS)
            signals["concurrencyEvidence"] = {
                **GREEN_SIGNALS["concurrencyEvidence"],
                "observedAt": stale,
                "acceptedEvidence": [
                    {**proof, "completedAt": stale}
                    for proof in GREEN_SIGNALS["concurrencyEvidence"]["acceptedEvidence"]
                ],
            }

            exit_code, stdout, _stderr = run_main(
                [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"],
                signals=signals,
            )

            persisted = self.read_latest(state_dir)
            printed = json.loads(stdout)
            self.assertEqual(exit_code, 0)
            self.assertEqual(persisted, printed)
            self.assertEqual(persisted["concurrency"]["gem"]["maxConcurrent"], 0)
            self.assertFalse(persisted["concurrency"]["gem"]["evidenceAccepted"])
            self.assertNotEqual(persisted, last_good)


class ConcurrencyRatchetTests(unittest.TestCase):
    """JOV-6462: raise approved capacity N→N+1 after sticky useful prove."""

    def approved_at(
        self, target: int, observed, *, digest_salt: str = ""
    ) -> dict[str, object]:
        observed_at = MODULE.isoformat(observed)
        signals = dict(GREEN_SIGNALS)
        evidence = capacity_evidence(target, observed_at)
        if digest_salt:
            for index, proof in enumerate(evidence["acceptedEvidence"], start=1):
                proof["outputDigest"] = hashlib.sha256(
                    f"{digest_salt}-{index}".encode()
                ).hexdigest()
                proof["completedAt"] = observed_at
        signals["concurrencyEvidence"] = evidence
        signals["independentReview"] = {
            **GREEN_SIGNALS["independentReview"],
            "observedAt": observed_at,
        }
        receipt = MODULE.evaluate(signals, observed_at)
        self.assertEqual(MODULE.approved_dispatch_concurrency(receipt), target)
        return receipt

    def write_latest(self, state_dir: pathlib.Path, receipt: dict[str, object]) -> None:
        state_dir.mkdir(parents=True, exist_ok=True)
        (state_dir / "latest.json").write_text(
            json.dumps(receipt, indent=2, sort_keys=True) + "\n", encoding="utf-8"
        )

    def read_latest(self, state_dir: pathlib.Path) -> dict[str, object]:
        return json.loads((state_dir / "latest.json").read_text(encoding="utf-8"))

    def persistable_max0(self, observed_at: str) -> dict[str, object]:
        signals = dict(GREEN_SIGNALS)
        signals["concurrencyEvidence"] = {
            "schema": MODULE.CONCURRENCY_SCHEMA,
            "accepted": False,
            "reason": "capacity-evidence-trust-context-unavailable",
        }
        receipt = MODULE.evaluate(signals, observed_at)
        receipt["signals"]["concurrencyEvidence"]["reason"] = (
            "capacity-evidence-trust-context-unavailable"
        )
        receipt["concurrency"]["gem"]["reason"] = (
            "capacity-evidence-trust-context-unavailable"
        )
        self.assertEqual(receipt["concurrency"]["gem"]["maxConcurrent"], 0)
        self.assertFalse(receipt["concurrency"]["gem"]["evidenceAccepted"])
        return receipt

    def test_predicates_raise_only_after_new_sticky_useful_proof(self):
        now = MODULE.utc_now()
        proven = self.approved_at(1, now - MODULE.timedelta(minutes=2))
        sticky = self.approved_at(
            1, now - MODULE.timedelta(minutes=1), digest_salt="landed"
        )
        same = json.loads(json.dumps(proven))
        unproven = self.persistable_max0(MODULE.isoformat(now))
        self.assertEqual(
            MODULE.should_raise_approved_capacity_target(sticky, proven), 2
        )
        self.assertIsNone(MODULE.should_raise_approved_capacity_target(same, proven))
        self.assertIsNone(MODULE.should_raise_approved_capacity_target(sticky, None))
        self.assertIsNone(
            MODULE.should_raise_approved_capacity_target(sticky, unproven)
        )
        self.assertIsNone(
            MODULE.should_raise_approved_capacity_target(unproven, proven)
        )

    def test_predicates_never_raise_when_unproven_or_max0(self):
        now = MODULE.utc_now()
        proven = self.approved_at(1, now - MODULE.timedelta(minutes=2))
        sticky = self.approved_at(1, now, digest_salt="later")
        unproven = self.persistable_max0(MODULE.isoformat(now))
        self.assertFalse(unproven["concurrency"]["gem"]["evidenceAccepted"])
        self.assertEqual(unproven["concurrency"]["gem"]["maxConcurrent"], 0)
        self.assertIsNone(
            MODULE.should_raise_approved_capacity_target(unproven, proven)
        )
        self.assertIsNone(
            MODULE.should_raise_approved_capacity_target(sticky, unproven)
        )
        closed = json.loads(json.dumps(sticky))
        closed["concurrency"]["gem"]["evidenceAccepted"] = False
        closed["concurrency"]["gem"]["maxConcurrent"] = 0
        closed["signals"]["concurrencyEvidence"]["accepted"] = False
        self.assertIsNone(MODULE.approved_dispatch_concurrency(closed))
        self.assertIsNone(MODULE.should_raise_approved_capacity_target(closed, proven))

    def test_predicates_stop_at_baseline_ceiling(self):
        now = MODULE.utc_now()
        baseline = self.approved_at(4, now - MODULE.timedelta(minutes=2))
        sticky = self.approved_at(4, now, digest_salt="still-busy")
        self.assertEqual(MODULE.ratchet_ceiling(), 4)
        self.assertIsNone(
            MODULE.should_raise_approved_capacity_target(sticky, baseline)
        )

    def test_persist_raises_target_after_sticky_useful_landing(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            now = MODULE.utc_now()
            proven = self.approved_at(1, now - MODULE.timedelta(minutes=2))
            MODULE.write_receipt(proven, state_dir)
            sticky_at = now - MODULE.timedelta(seconds=30)
            sticky = self.approved_at(1, sticky_at, digest_salt="merged")
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                returned = MODULE.persist_live_receipt(sticky, state_dir, now)

            persisted = self.read_latest(state_dir)
            self.assertEqual(returned, persisted)
            self.assertEqual(persisted["concurrency"]["gem"]["maxConcurrent"], 2)
            self.assertEqual(
                persisted["concurrency"]["gem"]["approvedCapacityTarget"], 2
            )
            self.assertEqual(persisted["remediationAdmission"]["maxConcurrent"], 2)
            self.assertTrue(persisted["concurrency"]["gem"]["evidenceAccepted"])
            self.assertEqual(
                persisted["concurrency"]["gem"]["ratchet"]["policy"],
                "concurrency-ratchet-v1",
            )
            self.assertIn(
                "raised approved capacity target 1 -> 2 after sticky useful prove",
                stderr.getvalue(),
            )

    def test_persist_does_not_raise_on_same_proofs_or_remint(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            now = MODULE.utc_now()
            proven = self.approved_at(1, now - MODULE.timedelta(minutes=2))
            self.write_latest(state_dir, proven)
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                refreshed = MODULE.persist_live_receipt(
                    json.loads(json.dumps(proven)), state_dir, now
                )
            self.assertEqual(refreshed["concurrency"]["gem"]["maxConcurrent"], 1)
            self.assertEqual(
                refreshed["concurrency"]["gem"]["approvedCapacityTarget"], 1
            )
            self.assertNotIn("raised approved capacity target", stderr.getvalue())

            self.write_latest(
                state_dir,
                self.persistable_max0(
                    MODULE.isoformat(now - MODULE.timedelta(minutes=1))
                ),
            )
            live = self.approved_at(1, now, digest_salt="remint-recovery")
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                reminted = MODULE.persist_live_receipt(live, state_dir, now)
            self.assertEqual(reminted["concurrency"]["gem"]["maxConcurrent"], 1)
            self.assertNotIn("raised approved capacity target", stderr.getvalue())
            self.assertIn("reminted lagging maxConcurrent=0 to 1", stderr.getvalue())

    def test_persist_restores_ratcheted_target_above_measured_proofs(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            now = MODULE.utc_now()
            proven = self.approved_at(1, now - MODULE.timedelta(minutes=2))
            ratcheted = MODULE.apply_approved_capacity_target(
                proven, 2, apply_seats=True, raised_from=1
            )
            MODULE.write_receipt(ratcheted, state_dir)
            live = json.loads(json.dumps(proven))
            live["observedAt"] = MODULE.isoformat(now - MODULE.timedelta(seconds=20))
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                returned = MODULE.persist_live_receipt(live, state_dir, now)

            persisted = self.read_latest(state_dir)
            self.assertEqual(returned, persisted)
            self.assertEqual(persisted["concurrency"]["gem"]["maxConcurrent"], 2)
            self.assertEqual(
                persisted["concurrency"]["gem"]["approvedCapacityTarget"], 2
            )
            self.assertIn("restored approved capacity target 2", stderr.getvalue())
            self.assertNotIn("raised approved capacity target", stderr.getvalue())


class DeploymentBindingTests(unittest.TestCase):
    def evaluate(self, signals: dict[str, object]) -> dict[str, object]:
        return MODULE.evaluate(dict(signals), MODULE.isoformat(MODULE.utc_now()))

    def test_complete_signal_fixture_does_not_launch_a_backlog_observation(self):
        with mock.patch.object(
            MODULE, "observe_capacity_workpad", side_effect=AssertionError("unexpected live observer")
        ):
            receipt = self.evaluate(GREEN_SIGNALS)
        self.assertEqual(receipt["state"], "GREEN")
        self.assertEqual(receipt["capacity"], GREEN_SIGNALS["capacityWorkpad"])

    def test_missing_capacity_signal_still_observes_the_exact_main(self):
        signals = dict(GREEN_SIGNALS)
        supplied = signals.pop("capacityWorkpad")
        with mock.patch.object(MODULE, "observe_capacity_workpad", return_value=supplied) as observe:
            receipt = self.evaluate(signals)
        observe.assert_called_once_with(runner=None, main_sha_value=MAIN_SHA)
        self.assertEqual(receipt["capacity"], supplied)

    def test_bound_production_is_green(self):
        receipt = self.evaluate(GREEN_SIGNALS)
        self.assertEqual(receipt["state"], "GREEN")
        self.assertTrue(receipt["promotionAdmission"]["allowed"])
        self.assertTrue(receipt["deploymentAdmission"]["allowed"])
        self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])
        self.assertTrue(receipt["remediationAdmission"]["localAllowed"])
        self.assertTrue(receipt["remediationAdmission"]["pushAllowed"])

    def test_green_factory_keeps_the_isolated_ui_docs_lane_open(self):
        """JOV-5340: GREEN must not strand isolated UI/docs promotion behind
        the full suite; the lane stays additive while mode stays normal."""
        receipt = self.evaluate(GREEN_SIGNALS)
        self.assertEqual(receipt["state"], "GREEN")
        self.assertEqual(receipt["promotionMode"], "normal")
        self.assertTrue(receipt["isolatedPromotionAdmission"]["allowed"])
        self.assertEqual(
            receipt["isolatedPromotionAdmission"]["activities"],
            ["ready-for-merge", "native-merge-queue", "merge"],
        )
        self.assertFalse(receipt["isolatedPromotionAdmission"]["deploymentsAllowed"])
        projection = subprocess.run(
            ["python3", str(ROOT / "scripts/fleet-gate/fleet_admission_receipt.py")],
            input=json.dumps(receipt), capture_output=True, text=True, check=False,
        )
        self.assertEqual(projection.returncode, 0, projection.stderr)

    def test_green_below_target_leases_off_green_ready_without_lane_receipt(self):
        """New leases key off greenReadyPrs < target, not eligiblePrs and not
        capacity evidence; a missing lane-capacity receipt is not a veto."""
        signals = dict(GREEN_SIGNALS)
        signals["concurrencyEvidence"] = None
        signals["queue"] = {
            "repository": "JovieInc/Jovie",
            "status": "known",
            "eligiblePrs": 40,
            "greenReadyPrs": 12,
            "target": 15,
        }

        receipt = self.evaluate(signals)

        self.assertEqual(receipt["state"], "GREEN")
        self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])
        self.assertTrue(receipt["workAdmission"]["newImplementationAllowed"])
        self.assertFalse(receipt["signals"]["concurrencyEvidence"]["accepted"])
        self.assertTrue(receipt["isolatedPromotionAdmission"]["allowed"])

    def test_contradictory_lane_receipt_still_vetoes_new_leases(self):
        signals = dict(GREEN_SIGNALS)
        signals["queue"] = {
            **GREEN_SIGNALS["queue"],
            "eligiblePrs": 40,
            "greenReadyPrs": 12,
            "laneCapacity": lane_capacity(7),
        }

        receipt = self.evaluate(signals)

        self.assertEqual(receipt["state"], "GREEN")
        self.assertFalse(receipt["workAdmission"]["newIssueLeaseAllowed"])

        # At-or-above target holds leases even without a lane receipt.
        signals["queue"] = {
            "repository": "JovieInc/Jovie",
            "status": "known",
            "eligiblePrs": 40,
            "greenReadyPrs": 15,
            "target": 15,
        }
        self.assertFalse(
            self.evaluate(signals)["workAdmission"]["newIssueLeaseAllowed"]
        )

    def test_lane_receipt_classifies_ci_separately_from_product_paths(self):
        now = MODULE.datetime(2026, 8, 28, 18, 0, tzinfo=MODULE.UTC)
        receipt = MODULE.build_lane_capacity_receipt(
            "JovieInc/Jovie",
            [
                {
                    "files": [
                        {"path": "scripts/fleet-gate/gem-priority-gate.py"},
                        {"path": "apps/web/app/page.tsx"},
                    ]
                }
            ],
            now,
            15,
            4,
        )
        self.assertNotIn("global", receipt)
        self.assertEqual(
            receipt["repositories"]["JovieInc/Jovie"], {"ready": 1, "budget": 15}
        )
        self.assertEqual(receipt["sharedResources"], {})
        self.assertEqual(
            receipt["lanes"]["lane:JovieInc/Jovie:symphony-control-plane"],
            {"ready": 1, "budget": 4},
        )
        self.assertEqual(
            receipt["lanes"]["risk:JovieInc/Jovie:control-plane"],
            {"ready": 1, "budget": 4},
        )
        self.assertEqual(
            receipt["lanes"]["artifact:JovieInc/Jovie:apps/web"],
            {"ready": 1, "budget": 4},
        )
        self.assertEqual(
            receipt["lanes"]["lane:JovieInc/Jovie:web"],
            {"ready": 1, "budget": 4},
        )

    def test_lane_receipt_populates_exact_resource_capacity(self):
        now = MODULE.datetime(2026, 8, 28, 18, 0, tzinfo=MODULE.UTC)
        receipt = MODULE.build_lane_capacity_receipt(
            "JovieInc/Jovie",
            [
                {
                    "files": [
                        {"path": ".github/workflows/ios-testflight.yml"},
                    ]
                }
            ],
            now,
            15,
            1,
        )

        self.assertEqual(
            receipt["sharedResources"]["github-actions:ios-testflight"],
            {
                "resource": "github-actions:ios-testflight",
                "ready": 1,
                "budget": 1,
                "consumers": [
                    "resource:JovieInc/Jovie:github-actions:ios-testflight"
                ],
            },
        )
        self.assertTrue(MODULE.valid_lane_capacity_receipt(receipt, now))

    def test_lane_receipt_rejects_stale_and_future_evidence(self):
        now = MODULE.datetime(2026, 8, 28, 18, 0, tzinfo=MODULE.UTC)
        for observed_at in (
            now - MODULE.QUEUE_SNAPSHOT_TTL - MODULE.timedelta(seconds=1),
            now + MODULE.timedelta(minutes=2),
        ):
            with self.subTest(observed_at=observed_at):
                receipt = lane_capacity(observed_at=observed_at)
                self.assertFalse(MODULE.valid_lane_capacity_receipt(receipt, now))

    def test_fleet_hold_does_not_pause_pr_remediation(self):
        signals = dict(GREEN_SIGNALS)
        signals["main"] = {"status": "red", "sha": MAIN_SHA}

        receipt = self.evaluate(signals)

        self.assertEqual(receipt["state"], "AMBER")
        self.assertFalse(receipt["promotionAdmission"]["allowed"])
        self.assertTrue(receipt["remediationAdmission"]["allowed"])
        self.assertTrue(receipt["remediationAdmission"]["localAllowed"])
        self.assertTrue(receipt["remediationAdmission"]["pushAllowed"])
        self.assertEqual(receipt["remediationAdmission"]["maxConcurrent"], 4)
        self.assertEqual(
            receipt["remediationAdmission"]["authority"],
            "single-pr-writer-exact-head",
        )
        self.assertIn(
            "expected-head-pr-update", receipt["remediationAdmission"]["activities"]
        )

    def test_stale_capacity_closes_mutation_but_keeps_diagnosis_live(self):
        signals = dict(GREEN_SIGNALS)
        stale = MODULE.isoformat(MODULE.utc_now() - MODULE.timedelta(days=2))
        signals["concurrencyEvidence"] = {
            **GREEN_SIGNALS["concurrencyEvidence"],
            "observedAt": stale,
            "acceptedEvidence": [
                {**proof, "completedAt": stale}
                for proof in GREEN_SIGNALS["concurrencyEvidence"]["acceptedEvidence"]
            ],
        }

        receipt = self.evaluate(signals)

        self.assertEqual(receipt["state"], "GREEN")
        self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])
        self.assertTrue(receipt["workAdmission"]["newImplementationAllowed"])
        self.assertTrue(receipt["remediationAdmission"]["allowed"])
        self.assertTrue(receipt["remediationAdmission"]["localAllowed"])
        self.assertFalse(receipt["remediationAdmission"]["pushAllowed"])
        self.assertEqual(receipt["remediationAdmission"]["maxConcurrent"], 0)
        self.assertEqual(receipt["concurrency"]["gem"]["maxConcurrent"], 0)
        self.assertEqual(receipt["concurrency"]["gem"]["runtimeFloor"], 1)
        self.assertFalse(receipt["concurrency"]["gem"]["evidenceAccepted"])
        self.assertFalse(receipt["concurrency"]["gem"]["newMutationAllowed"])
        self.assertEqual(
            receipt["concurrency"]["gem"]["reason"],
            "capacity-evidence-unproven-dispatch-closed",
        )

    def test_missing_or_malformed_capacity_closes_dispatch(self):
        for evidence in (None, {"schema": "malformed"}):
            with self.subTest(evidence=evidence):
                signals = dict(GREEN_SIGNALS)
                signals["concurrencyEvidence"] = evidence

                receipt = self.evaluate(signals)

                self.assertFalse(receipt["signals"]["concurrencyEvidence"]["accepted"])
                self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])
                self.assertFalse(receipt["remediationAdmission"]["pushAllowed"])
                self.assertEqual(receipt["remediationAdmission"]["maxConcurrent"], 0)
                self.assertEqual(receipt["concurrency"]["gem"]["maxConcurrent"], 0)
                self.assertEqual(receipt["concurrency"]["gem"]["runtimeFloor"], 1)

    def test_useful_turn_proofs_are_accepted_up_to_forty(self):
        for target in (1, 2, 8, 40):
            with self.subTest(target=target):
                signals = dict(GREEN_SIGNALS)
                signals["concurrencyEvidence"] = capacity_evidence(target)
                receipt = self.evaluate(signals)
                self.assertTrue(receipt["concurrency"]["gem"]["evidenceAccepted"])
                self.assertEqual(receipt["concurrency"]["gem"]["maxConcurrent"], target)
                self.assertEqual(receipt["remediationAdmission"]["maxConcurrent"], target)
                self.assertEqual(receipt["concurrency"]["gem"]["reason"], "execution-proven-useful-turns")
                self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])

    def test_one_profile_cannot_multiply_seats_or_use_boolean_zero(self):
        now = MODULE.utc_now()
        evidence = capacity_evidence(2, MODULE.isoformat(now))
        evidence["acceptedEvidence"][1]["profile"] = evidence["acceptedEvidence"][0]["profile"]
        evidence["acceptedEvidence"][1]["model"] = "gpt-5.5"
        self.assertFalse(MODULE.validate_capacity_receipt(evidence, now)[0])
        evidence = capacity_evidence(1, MODULE.isoformat(now))
        evidence["acceptedEvidence"][0]["rc"] = False
        self.assertFalse(MODULE.validate_capacity_receipt(evidence, now)[0])
        evidence = capacity_evidence(1, MODULE.isoformat(now))
        evidence["severeIncidents"] = False
        self.assertFalse(MODULE.validate_capacity_receipt(evidence, now)[0])

    def test_observe_concurrency_rejects_oauth_source_and_target_mismatch(self):
        now = MODULE.utc_now()
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "concurrency.json"
            cases = (
                (capacity_evidence(1, MODULE.isoformat(now)), True),
                ({**capacity_evidence(1, MODULE.isoformat(now)), "source": "live-oauth-cli-seats"}, False),
                ({**capacity_evidence(1, MODULE.isoformat(now)), "target": 2}, False),
            )
            for value, expected in cases:
                with self.subTest(value=value):
                    path.write_text(
                        json.dumps(value),
                        encoding="utf-8",
                    )
                    evidence = MODULE.observe_concurrency(path, now)
                    self.assertEqual(evidence["accepted"], expected)

    def test_jovie_mq_red_does_not_freeze_lyb_or_ovie_intake(self):
        signals = dict(GREEN_SIGNALS)
        signals["closureHealth"] = {
            "schema": "jovie-closure-health/v1",
            "repository": "JovieInc/Jovie",
            "status": "red",
            "authority": "Summer",
            "newIssueIntakeAllowed": True,
            "promotionContinues": True,
            "remediationContinues": True,
            "reasons": [
                "native-queue-empty-with-eligible-over-15m",
                "native-queue-unmergeable",
            ],
        }

        receipt = self.evaluate(signals)
        products = receipt["closureAdmission"]["products"]

        self.assertTrue(receipt["closureAdmission"]["newIssueIntakeAllowed"])
        self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])
        self.assertTrue(products["jovie"]["newIssueIntakeAllowed"])
        self.assertTrue(products["logyourbody"]["newIssueIntakeAllowed"])
        self.assertTrue(receipt["workAdmission"]["productNewIssueLeaseAllowed"]["logyourbody"])
        self.assertTrue(receipt["closureAdmission"]["remediationContinues"])
        self.assertTrue(receipt["remediationAdmission"]["allowed"])
        self.assertTrue(receipt["promotionAdmission"]["allowed"])

    def test_closure_health_red_blocks_new_issue_lease_without_blocking_queue_or_remediation(self):
        signals = dict(GREEN_SIGNALS)
        signals["closureHealth"] = {
            "schema": "jovie-closure-health/v1",
            "status": "red",
            "authority": "Summer",
            "newIssueIntakeAllowed": False,
            "promotionContinues": True,
            "remediationContinues": True,
            "reasons": ["duplicate-issue-lanes-unresolved"],
        }

        receipt = self.evaluate(signals)

        self.assertEqual(receipt["state"], "GREEN")
        self.assertFalse(receipt["closureAdmission"]["newIssueIntakeAllowed"])
        self.assertFalse(receipt["workAdmission"]["newIssueLeaseAllowed"])
        self.assertNotIn("approved-issue-lease", receipt["workAdmission"]["activities"])
        self.assertNotIn("isolated-implementation", receipt["workAdmission"]["activities"])
        self.assertTrue(receipt["promotionAdmission"]["allowed"])
        self.assertTrue(receipt["remediationAdmission"]["allowed"])
        self.assertTrue(receipt["remediationAdmission"]["pushAllowed"])

    def test_issue_blocked_and_systems_down_keep_distinct_admission_effects(self):
        closure_blocked = dict(GREEN_SIGNALS)
        closure_blocked["closureHealth"] = {
            **GREEN_SIGNALS["closureHealth"],
            "status": "red",
            "newIssueIntakeAllowed": False,
            "reasons": ["duplicate-issue-lanes-unresolved"],
        }
        issue_receipt = self.evaluate(closure_blocked)
        self.assertEqual(issue_receipt["state"], "GREEN")
        self.assertFalse(issue_receipt["closureAdmission"]["newIssueIntakeAllowed"])
        self.assertFalse(issue_receipt["workAdmission"]["newIssueLeaseAllowed"])
        self.assertTrue(issue_receipt["promotionAdmission"]["allowed"])
        self.assertTrue(issue_receipt["remediationAdmission"]["allowed"])

        systems_down = dict(GREEN_SIGNALS)
        systems_down["controller"] = {
            "status": "failed",
            "kind": "symphony",
            "error": "controller-observation-failed: Connection refused",
        }
        system_receipt = self.evaluate(systems_down)
        self.assertEqual(system_receipt["promotionMode"], "hold-intake")
        self.assertTrue(system_receipt["closureAdmission"]["newIssueIntakeAllowed"])
        self.assertFalse(system_receipt["workAdmission"]["newIssueLeaseAllowed"])
        self.assertFalse(system_receipt["deploymentAdmission"]["allowed"])

    def test_queue_empty_closure_red_feeds_hold_intake_not_blocked(self):
        """native-queue-empty-with-eligible is a feed signal: blocking
        admission deadlocks (queue stays empty BECAUSE admission is blocked).
        With main/production green and integrity clear, promotion resumes in
        hold-intake even while the controller signal is failed (today's
        controller failure was itself caused by the blocked-mode queue-noop)."""
        signals = dict(GREEN_SIGNALS)
        signals["controller"] = {
            "status": "failed",
            "error": "queue-noop: promotion-mode=blocked",
        }
        signals["closureHealth"] = {
            "schema": "jovie-closure-health/v1",
            "status": "red",
            "authority": "Summer",
            "newIssueIntakeAllowed": False,
            "promotionContinues": True,
            "remediationContinues": True,
            "reasons": ["native-queue-empty-with-eligible-over-15m"],
        }
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["state"], "AMBER")
        self.assertEqual(receipt["promotionMode"], "hold-intake")
        # New-issue intake stays closed; only promotion resumes.
        self.assertFalse(receipt["closureAdmission"]["newIssueIntakeAllowed"])

        # Unrelated closure debt still holds intake, not qualified source promotion.
        signals["closureHealth"]["reasons"] = [
            "native-queue-empty-with-eligible-over-15m",
            "duplicate-issue-lanes-unresolved",
        ]
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["promotionMode"], "hold-intake")
        self.assertFalse(receipt["workAdmission"]["newIssueLeaseAllowed"])

    def test_queue_empty_feed_does_not_mint_hold_intake_without_review(self):
        signals = dict(GREEN_SIGNALS)
        signals["independentReview"] = {
            **GREEN_SIGNALS["independentReview"],
            "headSha": "b" * 40,
        }
        signals["closureHealth"] = {
            "schema": "jovie-closure-health/v1",
            "status": "red",
            "authority": "Summer",
            "newIssueIntakeAllowed": False,
            "promotionContinues": True,
            "remediationContinues": True,
            "reasons": ["native-queue-empty-with-eligible-over-15m"],
        }
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["state"], "AMBER")
        self.assertNotEqual(receipt["promotionMode"], "hold-intake")
        self.assertFalse(receipt["promotionAdmission"]["allowed"])
        self.assertFalse(receipt["reviewAdmission"]["allowed"])

    def test_capacity_parked_controller_feeds_hold_intake(self):
        """Live 2026-09-04 01:20Z receipt: main green, production green but
        unbound, integrity clear, queue known, controller failed — the
        Symphony burrito parked on Codex usage-limit cooldown. Promotion of
        already-green PRs needs zero Codex capacity, so AMBER degrades to
        hold-intake instead of stalling the merge queue in blocked."""
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green", "deployedSha": "b" * 40}
        signals["controller"] = {
            "status": "failed",
            "error": "controller-observation-failed: Connection refused",
        }
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["state"], "AMBER")
        self.assertEqual(receipt["promotionMode"], "hold-intake")
        self.assertEqual(
            {reason["code"] for reason in receipt["reasons"]},
            {"controller-failure", "production-deployment-unbound"},
        )
        # Deployment authority still requires a live green controller.
        self.assertFalse(receipt["deploymentAdmission"]["allowed"])

    def test_capacity_parked_controller_with_bound_production_feeds_hold_intake(self):
        signals = dict(GREEN_SIGNALS)
        signals["controller"] = {
            "status": "failed",
            "error": "controller-observation-failed: Connection refused",
        }
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["state"], "AMBER")
        self.assertEqual(receipt["promotionMode"], "hold-intake")
        self.assertEqual(
            {reason["code"] for reason in receipt["reasons"]},
            {"controller-failure"},
        )

    def test_capacity_parked_controller_with_extra_reason_stays_blocked(self):
        # production red adds production-not-green, outside the allowed pair.
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "red"}
        signals["controller"] = {"status": "failed"}
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["promotionMode"], "blocked")

    def test_capacity_parked_controller_with_red_main_stays_off_hold_intake(self):
        signals = dict(GREEN_SIGNALS)
        signals["main"] = {"status": "red", "sha": MAIN_SHA}
        signals["controller"] = {"status": "failed"}
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["promotionMode"], "draft-only")

    def test_unknown_controller_stays_blocked(self):
        # controller-unknown is not in the capacity-park reason pair: an
        # unclassified controller observation still freezes promotion.
        signals = dict(GREEN_SIGNALS)
        signals["controller"] = {"status": "unknown"}
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["promotionMode"], "blocked")

    def test_capacity_parked_controller_with_stale_review_stays_blocked(self):
        # A non-accepted exact-head review adds its own reason, which fails
        # the {controller-failure, production-deployment-unbound} subset.
        signals = dict(GREEN_SIGNALS)
        signals["controller"] = {"status": "failed"}
        signals["independentReview"] = None
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["promotionMode"], "blocked")

    def test_stale_or_missing_capacity_closes_mutation_admission(self):
        stale = MODULE.isoformat(MODULE.utc_now() - MODULE.timedelta(days=2))
        for evidence in (
            {
                **GREEN_SIGNALS["concurrencyEvidence"],
                "observedAt": stale,
                "acceptedEvidence": [
                    {**proof, "completedAt": stale}
                    for proof in GREEN_SIGNALS["concurrencyEvidence"]["acceptedEvidence"]
                ],
            },
            None,
            {"schema": "malformed"},
        ):
            with self.subTest(evidence=evidence):
                signals = dict(GREEN_SIGNALS)
                signals["concurrencyEvidence"] = evidence
                receipt = self.evaluate(signals)
                self.assertFalse(receipt["signals"]["concurrencyEvidence"]["accepted"])
                self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])
                self.assertTrue(receipt["workAdmission"]["newImplementationAllowed"])
                self.assertTrue(receipt["remediationAdmission"]["localAllowed"])
                self.assertFalse(receipt["remediationAdmission"]["pushAllowed"])
                self.assertEqual(receipt["remediationAdmission"]["maxConcurrent"], 0)
                self.assertEqual(receipt["concurrency"]["gem"]["runtimeFloor"], 1)

    def test_schema_valid_closure_health_without_stack_fields_stays_persistable(self):
        receipt = self.evaluate(GREEN_SIGNALS)
        closure = receipt["signals"]["closureHealth"]

        self.assertEqual(closure["status"], "healthy")
        self.assertEqual(closure["stackHealth"], MODULE.empty_stack_health())
        self.assertEqual(closure["repairActions"], [])

        malformed = dict(GREEN_SIGNALS)
        malformed["closureHealth"] = {
            **GREEN_SIGNALS["closureHealth"],
            "stackHealth": {"maxDepth": 4},
            "repairActions": {"rootPr": 1},
        }
        coerced = self.evaluate(malformed)["signals"]["closureHealth"]
        self.assertEqual(coerced["status"], "healthy")
        self.assertEqual(coerced["stackHealth"], MODULE.empty_stack_health())
        self.assertEqual(coerced["repairActions"], [])

    def test_missing_closure_health_fails_new_intake_closed_without_stopping_promotion(self):
        signals = dict(GREEN_SIGNALS)
        signals.pop("closureHealth")

        receipt = self.evaluate(signals)

        self.assertEqual(receipt["state"], "GREEN")
        self.assertFalse(receipt["closureAdmission"]["newIssueIntakeAllowed"])
        self.assertEqual(
            receipt["closureAdmission"]["reasons"],
            ["closure-health-receipt-missing-or-malformed"],
        )
        self.assertFalse(receipt["workAdmission"]["newIssueLeaseAllowed"])
        self.assertTrue(receipt["promotionAdmission"]["allowed"])
        self.assertEqual(
            receipt["signals"]["closureHealth"]["schema"],
            "jovie-closure-health/v1",
        )
        self.assertEqual(
            receipt["signals"]["closureHealth"]["stackHealth"],
            {
                "maxDepth": MODULE.STACK_MAX_DEPTH,
                "roots": [],
                "violations": [],
                "repairActions": [],
            },
        )
        self.assertEqual(receipt["signals"]["closureHealth"]["repairActions"], [])

    def test_severe_gate_failure_keeps_diagnosis_live_but_blocks_remote_push(self):
        receipt = MODULE.failed_evaluation_receipt(ValueError("integrity unknown"))

        self.assertEqual(receipt["state"], "RED")
        self.assertFalse(receipt["workAdmission"]["allowed"])
        self.assertFalse(receipt["promotionAdmission"]["allowed"])
        self.assertTrue(receipt["remediationAdmission"]["allowed"])
        self.assertTrue(receipt["remediationAdmission"]["localAllowed"])
        self.assertFalse(receipt["remediationAdmission"]["pushAllowed"])
        self.assertEqual(receipt["remediationAdmission"]["maxConcurrent"], 0)
        self.assertEqual(receipt["concurrency"]["gem"]["maxConcurrent"], 0)
        self.assertEqual(receipt["concurrency"]["gem"]["runtimeFloor"], 1)
        self.assertFalse(receipt["concurrency"]["gem"]["evidenceAccepted"])
        self.assertIn("diagnose-pr", receipt["remediationAdmission"]["activities"])
        self.assertEqual(
            receipt["signals"]["closureHealth"]["stackHealth"],
            {
                "maxDepth": MODULE.STACK_MAX_DEPTH,
                "roots": [],
                "violations": [],
                "repairActions": [],
            },
        )
        self.assertEqual(receipt["signals"]["closureHealth"]["repairActions"], [])
        sys.path.insert(0, str(GATE.parent))
        from gem_gate_contract import validate_gate_result

        self.assertEqual(
            validate_gate_result(0, json.dumps(receipt), "remediation")["state"],
            "RED",
        )

    def test_queue_observation_uses_compact_merge_state_without_nested_rollups(self):
        prs = [
            {
                "number": 1,
                "isDraft": False,
                "labels": [],
                "mergeStateStatus": "CLEAN",
            },
            {
                "number": 2,
                "isDraft": False,
                "labels": [],
                "mergeStateStatus": "BLOCKED",
            },
            {
                "number": 3,
                "isDraft": True,
                "labels": [],
                "mergeStateStatus": "CLEAN",
            },
            {
                "number": 4,
                "isDraft": False,
                "labels": [{"name": "queue-deferred"}],
                "mergeStateStatus": "CLEAN",
            },
        ]
        completed = subprocess.CompletedProcess(
            args=["gh"], returncode=0, stdout=json.dumps(prs), stderr=""
        )

        with mock.patch.object(MODULE.subprocess, "run", return_value=completed):
            observed = MODULE.observe_queue("JovieInc/Jovie", 15)

        self.assertEqual(observed["eligiblePrs"], 2)
        self.assertEqual(observed["greenReadyPrs"], 1)
        self.assertEqual(observed["target"], 15)

    def test_queue_observation_retries_transient_gateway_failure(self):
        timeout = subprocess.CalledProcessError(
            1, ["gh"], stderr="GraphQL: HTTP 504 Gateway Timeout"
        )
        completed = subprocess.CompletedProcess(
            args=["gh"],
            returncode=0,
            stdout=json.dumps([
                {"number": 1, "isDraft": False, "labels": [], "mergeStateStatus": "CLEAN"}
            ]),
            stderr="",
        )
        with (
            mock.patch.object(MODULE.subprocess, "run", side_effect=[timeout, completed]) as run,
            mock.patch.object(MODULE.time, "sleep") as sleep,
        ):
            observed = MODULE.observe_queue("JovieInc/Jovie", 15)

        self.assertEqual(observed["status"], "known")
        self.assertEqual(observed["greenReadyPrs"], 1)
        self.assertEqual(run.call_count, 2)
        sleep.assert_called_once_with(1)

    def test_queue_observation_preserves_unknown_after_nontransient_failure(self):
        failure = subprocess.CalledProcessError(1, ["gh"], stderr="authentication required")
        with mock.patch.object(MODULE.subprocess, "run", side_effect=failure):
            observed = MODULE.observe_queue("JovieInc/Jovie", 15)

        self.assertEqual(observed["status"], "unknown")

    def test_queue_observation_writes_and_reuses_last_known_after_transient_blip(self):
        completed = subprocess.CompletedProcess(
            args=["gh"],
            returncode=0,
            stdout=json.dumps([
                {"number": 1, "isDraft": False, "labels": [], "mergeStateStatus": "CLEAN"}
            ]),
            stderr="",
        )
        timeout = subprocess.CalledProcessError(
            1, ["gh"], stderr="HTTP 503: No server is currently available"
        )
        now = MODULE.datetime(2026, 8, 17, 18, 30, tzinfo=MODULE.UTC)
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "queue-snapshot.json"
            with mock.patch.object(MODULE.subprocess, "run", return_value=completed):
                live = MODULE.observe_queue(
                    "JovieInc/Jovie", 16, snapshot_path=path, now=now
                )
            written = json.loads(path.read_text(encoding="utf-8"))
            with (
                mock.patch.object(MODULE.subprocess, "run", side_effect=timeout),
                mock.patch.object(MODULE.time, "sleep"),
            ):
                cached = MODULE.observe_queue(
                    "JovieInc/Jovie",
                    16,
                    snapshot_path=path,
                    now=now + MODULE.timedelta(minutes=2),
                )

        self.assertEqual(live["status"], "known")
        self.assertEqual(live["source"], "live")
        self.assertEqual(written["schema"], "jovie-queue-snapshot/v2")
        self.assertEqual(written["repository"], "JovieInc/Jovie")
        self.assertEqual(written["laneCapacity"]["schema"], "jovie-lane-capacity/v2")
        self.assertEqual(written["laneCapacity"]["repositories"]["JovieInc/Jovie"]["ready"], 1)
        self.assertEqual(written["greenReadyPrs"], 1)
        self.assertEqual(cached["status"], "known")
        self.assertEqual(cached["source"], "last-known")
        self.assertEqual(cached["greenReadyPrs"], 1)
        self.assertEqual(cached["target"], 16)
        self.assertIn("queue-observation-failed-used-last-known", cached["error"])

    def test_controller_observation_reuses_last_known_after_connection_refused(self):
        now = MODULE.datetime(2026, 8, 19, 22, 40, tzinfo=MODULE.UTC)

        class FakeResponse:
            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self):
                return b'{"running":[],"retrying":[]}'

        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "controller-snapshot.json"
            with mock.patch.object(MODULE.urllib.request, "urlopen", return_value=FakeResponse()):
                live = MODULE.observe_controller(
                    "http://127.0.0.1:4041/api/v1/state",
                    snapshot_path=path,
                    now=now,
                )
            with mock.patch.object(
                MODULE.urllib.request,
                "urlopen",
                side_effect=ConnectionRefusedError("Connection refused"),
            ):
                cached = MODULE.observe_controller(
                    "http://127.0.0.1:4041/api/v1/state",
                    snapshot_path=path,
                    now=now + MODULE.timedelta(minutes=2),
                )
            with mock.patch.object(
                MODULE.urllib.request,
                "urlopen",
                side_effect=ConnectionRefusedError("Connection refused"),
            ):
                stale = MODULE.observe_controller(
                    "http://127.0.0.1:4041/api/v1/state",
                    snapshot_path=path,
                    now=now + MODULE.timedelta(minutes=11),
                )

        self.assertEqual(live["status"], "green")
        self.assertEqual(live["source"], "live")
        self.assertEqual(cached["status"], "green")
        self.assertEqual(cached["source"], "last-known")
        self.assertIn("controller-observation-failed-used-last-known", cached["error"])
        # JOV-8000 follow-up 24: the stale-TTL connection refusal against the
        # retired :4041 endpoint reads parked (the permanent retired-endpoint
        # class) instead of failed.
        self.assertEqual(stale["status"], "parked")
        self.assertTrue(stale["retired"])

    def test_retired_controller_endpoint_observes_parked(self):
        """JOV-8000 follow-up 24: the default symphony URL is the RETIRED
        Elixir endpoint (:4041, decommissioned per #20931). Connection
        refused against it is the permanent retired-endpoint class: the
        observation names it parked with the retired flag instead of a
        crash-shaped failed, and a NON-retired URL keeps failed."""
        now = MODULE.datetime(2026, 10, 9, 22, 40, tzinfo=MODULE.UTC)
        with mock.patch.object(
            MODULE.urllib.request,
            "urlopen",
            side_effect=ConnectionRefusedError("Connection refused"),
        ):
            retired = MODULE.observe_controller(
                "http://127.0.0.1:4041/api/v1/state",
                now=now,
            )
        self.assertEqual(retired["status"], "parked")
        self.assertTrue(retired["retired"])
        self.assertIn("controller-endpoint-retired", retired["error"])
        with mock.patch.object(
            MODULE.urllib.request,
            "urlopen",
            side_effect=ConnectionRefusedError("Connection refused"),
        ):
            other = MODULE.observe_controller(
                "http://127.0.0.1:9999/api/v1/state",
                now=now,
            )
        self.assertEqual(other["status"], "failed")
        self.assertNotIn("retired", other)

    def test_parked_controller_with_bound_production_feeds_hold_intake(self):
        """The parked (retired-endpoint) controller keeps the
        controller-failure family reason so the hold-intake bounded set
        still engages — promotion of already-green PRs continues."""
        signals = dict(GREEN_SIGNALS)
        signals["controller"] = {
            "status": "parked",
            "retired": True,
            "error": "controller-endpoint-retired: Connection refused",
        }
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["state"], "AMBER")
        self.assertEqual(receipt["promotionMode"], "hold-intake")
        self.assertEqual(
            {reason["code"] for reason in receipt["reasons"]},
            {"controller-failure"},
        )

    def test_parked_controller_with_red_production_stays_blocked(self):
        # production red adds production-not-green, outside the allowed pair.
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "red"}
        signals["controller"] = {
            "status": "parked",
            "retired": True,
        }
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["promotionMode"], "blocked")

    def test_parked_controller_does_not_hold_runtime_intake(self):
        """A CRASHED controller (failed) holds runtime intake even in
        hold-intake; a parked (retired) controller does not — the
        hold-intake comment's own promise: already-green PRs keep
        promoting while the controller is parked."""
        base = dict(GREEN_SIGNALS)
        base["production"] = {"status": "green", "deployedSha": "b" * 40}

        crashed = dict(base)
        crashed["controller"] = {"status": "failed"}
        crashed_receipt = self.evaluate(crashed)
        self.assertEqual(crashed_receipt["promotionMode"], "hold-intake")
        self.assertEqual(
            crashed_receipt["workAdmission"]["activities"], ["tests", "review"]
        )

        parked = dict(base)
        parked["controller"] = {"status": "parked", "retired": True}
        parked_receipt = self.evaluate(parked)
        self.assertEqual(parked_receipt["promotionMode"], "hold-intake")
        self.assertNotEqual(
            parked_receipt["workAdmission"]["activities"], ["tests", "review"]
        )

    def test_last_known_green_controller_keeps_hold_intake(self):
        now = MODULE.datetime(2026, 8, 19, 22, 40, tzinfo=MODULE.UTC)
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green", "deployedSha": "b" * 40}
        signals["independentReview"] = {
            **GREEN_SIGNALS["independentReview"],
            "observedAt": MODULE.isoformat(now),
        }
        signals["controller"] = {"status": "green", "source": "last-known"}
        receipt = MODULE.evaluate(signals, MODULE.isoformat(now))
        self.assertEqual(receipt["promotionMode"], "hold-intake")

    def test_failed_controller_observation_preserves_qualified_source_admission(self):
        # A failed :4041 probe with main/production green and no reason
        # outside {controller-failure, production-deployment-unbound} is the
        # Codex-capacity park shape (live 2026-09-04 01:20Z): promotion
        # resumes in hold-intake instead of stalling the queue in blocked.
        now = MODULE.datetime(2026, 8, 19, 22, 40, tzinfo=MODULE.UTC)
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green", "deployedSha": "b" * 40}
        signals["independentReview"] = {
            **GREEN_SIGNALS["independentReview"],
            "observedAt": MODULE.isoformat(now),
        }
        signals["controller"] = {
            "status": "failed",
            "error": "controller-observation-failed: Connection refused",
        }
        receipt = MODULE.evaluate(signals, MODULE.isoformat(now))
        self.assertEqual(receipt["promotionMode"], "hold-intake")
        self.assertFalse(receipt["controllerRepairAdmission"]["allowed"])
        self.assertFalse(receipt["promotionAdmission"]["allowed"])
        self.assertTrue(receipt["alreadyAdmittedCohort"]["preserve"])
        self.assertFalse(receipt["alreadyAdmittedCohort"]["newIntakeAllowed"])
        self.assertTrue(receipt_satisfies_autoenroll(receipt))
        self.assertTrue(jq_accepts_autoenroll_receipt(receipt))

    def test_controller_outage_closure_debt_does_not_deadlock_exact_repair(self):
        now = MODULE.datetime(2026, 8, 19, 22, 40, tzinfo=MODULE.UTC)
        for status, reasons in (
            ("grace", []),
            ("red", ["queue-controller-red-over-10m"]),
            ("red", ["internally-repairable-prs-open", "no-merge-progress-over-1h"]),
            (
                "red",
                [
                    "internally-repairable-prs-open",
                    "no-merge-progress-over-1h",
                    "queue-controller-red-over-10m",
                ],
            ),
        ):
            with self.subTest(status=status):
                signals = dict(GREEN_SIGNALS)
                signals["independentReview"] = {
                    **GREEN_SIGNALS["independentReview"],
                    "observedAt": MODULE.isoformat(now),
                }
                signals["controller"] = {"status": "failed"}
                signals["closureHealth"] = {
                    **GREEN_SIGNALS["closureHealth"],
                    "status": status,
                    "newIssueIntakeAllowed": False,
                    "reasons": reasons,
                }
                receipt = MODULE.evaluate(signals, MODULE.isoformat(now))
                self.assertEqual(receipt["promotionMode"], "hold-intake")
                self.assertFalse(receipt["controllerRepairAdmission"]["allowed"])
                self.assertFalse(receipt["closureAdmission"]["newIssueIntakeAllowed"])

    def test_unknown_closure_observation_blocks_controller_repair(self):
        now = MODULE.datetime(2026, 8, 19, 22, 40, tzinfo=MODULE.UTC)
        signals = dict(GREEN_SIGNALS)
        signals["independentReview"] = {
            **GREEN_SIGNALS["independentReview"],
            "observedAt": MODULE.isoformat(now),
        }
        signals["controller"] = {"status": "failed"}
        signals["closureHealth"] = {
            **GREEN_SIGNALS["closureHealth"],
            "status": "red",
            "newIssueIntakeAllowed": False,
            "reasons": ["closure-observation-unknown"],
        }
        receipt = MODULE.evaluate(signals, MODULE.isoformat(now))
        self.assertEqual(receipt["promotionMode"], "hold-intake")
        self.assertFalse(receipt["controllerRepairAdmission"]["allowed"])

    def test_unrelated_closure_debt_still_blocks_controller_repair(self):
        now = MODULE.datetime(2026, 8, 19, 22, 40, tzinfo=MODULE.UTC)
        signals = dict(GREEN_SIGNALS)
        signals["independentReview"] = {
            **GREEN_SIGNALS["independentReview"],
            "observedAt": MODULE.isoformat(now),
        }
        signals["controller"] = {"status": "failed"}
        signals["closureHealth"] = {
            **GREEN_SIGNALS["closureHealth"],
            "status": "red",
            "newIssueIntakeAllowed": False,
            "reasons": [
                "closure-observation-unknown",
                "duplicate-issue-lanes-unresolved",
            ],
        }
        receipt = MODULE.evaluate(signals, MODULE.isoformat(now))
        self.assertEqual(receipt["promotionMode"], "hold-intake")
        self.assertFalse(receipt["controllerRepairAdmission"]["allowed"])


    def test_queue_observation_does_not_reuse_stale_or_auth_last_known(self):
        timeout = subprocess.CalledProcessError(
            1, ["gh"], stderr="HTTP 503: No server is currently available"
        )
        auth = subprocess.CalledProcessError(1, ["gh"], stderr="authentication required")
        now = MODULE.datetime(2026, 8, 17, 18, 30, tzinfo=MODULE.UTC)
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "queue-snapshot.json"
            path.write_text(
                json.dumps(
                    {
                        "schema": "jovie-queue-snapshot/v1",
                        "status": "known",
                        "eligiblePrs": 4,
                        "greenReadyPrs": 2,
                        "target": 16,
                        "observedAt": MODULE.isoformat(now),
                    }
                ),
                encoding="utf-8",
            )
            with (
                mock.patch.object(MODULE.subprocess, "run", side_effect=timeout),
                mock.patch.object(MODULE.time, "sleep"),
            ):
                stale = MODULE.observe_queue(
                    "JovieInc/Jovie",
                    16,
                    snapshot_path=path,
                    now=now + MODULE.timedelta(minutes=11),
                )
            with mock.patch.object(MODULE.subprocess, "run", side_effect=auth):
                denied = MODULE.observe_queue(
                    "JovieInc/Jovie",
                    16,
                    snapshot_path=path,
                    now=now + MODULE.timedelta(minutes=1),
                )

        self.assertEqual(stale["status"], "unknown")
        self.assertEqual(denied["status"], "unknown")

    def test_stale_deployment_sha_freezes_promotion_but_allows_catchup_deploy(self):
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green", "deployedSha": "b" * 7}
        signals["concurrencyEvidence"] = capacity_evidence(40)
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["state"], "AMBER")
        self.assertEqual(receipt["promotionMode"], "hold-intake")
        self.assertEqual(
            receipt["alreadyAdmittedCohort"],
            {
                "preserve": True,
                "newIntakeAllowed": True,
                "semantics": "preserve-cohort-and-continue-isolated-implementation",
            },
        )
        self.assertFalse(receipt["promotionAdmission"]["allowed"])
        self.assertTrue(receipt["deploymentAdmission"]["allowed"])
        self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])
        self.assertEqual(
            receipt["productionUnboundRepairAdmission"],
            {
                "allowed": True,
                "condition": "production-deployment-unbound",
                "mainSha": MAIN_SHA,
                "deployedSha": "b" * 7,
                "scope": "event-scoped-exact-pr-head-with-bound-repair-attestation",
                "maxConcurrent": 40,
                "deploymentsAllowed": False,
                "authority": "canonical-merge-queue-controller",
            },
        )
        projection = subprocess.run(
            ["python3", str(ROOT / "scripts/fleet-gate/fleet_admission_receipt.py")],
            input=json.dumps(receipt), capture_output=True, text=True, check=False,
        )
        self.assertEqual(projection.returncode, 0, projection.stderr)
        self.assertIn(
            "production-deployment-unbound",
            {reason["code"] for reason in receipt["reasons"]},
        )

    def test_oauth_capacity_source_closes_dispatch(self):
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green", "deployedSha": "b" * 7}
        signals["concurrencyEvidence"] = {
            **GREEN_SIGNALS["concurrencyEvidence"],
            "accepted": False,
            "target": 1,
            "source": "live-oauth-cli-seats",
            "providers": {
                "codex": {"ready": 0, "reason": "usageLimitExceeded-excluded"},
                "grok": {"enrolled": 1, "ready": 1, "reason": "oauth-enrolled"},
                "kimi": {"enrolled": 1, "ready": 1, "reason": "oauth-enrolled"},
            },
        }
        # Without fallbackSeats evidence, fail closed to the floor even if
        # concurrencyEvidence reports ready Grok/Kimi providers. Codex
        # exhaustion still closes gem dispatch; it must not zero unbound repair.
        receipt = self.evaluate(signals)

        self.assertEqual(receipt["promotionMode"], "hold-intake")
        self.assertTrue(receipt["productionUnboundRepairAdmission"]["allowed"])
        self.assertEqual(receipt["productionUnboundRepairAdmission"]["maxConcurrent"], 1)
        self.assertFalse(receipt["productionUnboundRepairAdmission"]["deploymentsAllowed"])
        projection = subprocess.run(
            ["python3", str(ROOT / "scripts/fleet-gate/fleet_admission_receipt.py")],
            input=json.dumps(receipt), capture_output=True, text=True, check=False,
        )
        self.assertEqual(projection.returncode, 0, projection.stderr)
        self.assertEqual(receipt["isolatedPromotionAdmission"]["maxConcurrent"], 1)
        self.assertEqual(receipt["remediationAdmission"]["maxConcurrent"], 0)
        self.assertFalse(receipt["remediationAdmission"]["pushAllowed"])

        signals["fallbackSeats"] = fallback_seat_signal(True, False)
        one_seat = self.evaluate(signals)
        self.assertEqual(one_seat["productionUnboundRepairAdmission"]["maxConcurrent"], 4)
        self.assertFalse(one_seat["productionUnboundRepairAdmission"]["deploymentsAllowed"])
        self.assertEqual(one_seat["isolatedPromotionAdmission"]["maxConcurrent"], 1)

        signals["fallbackSeats"] = fallback_seat_signal(True, True)
        scaled = self.evaluate(signals)
        self.assertEqual(scaled["productionUnboundRepairAdmission"]["maxConcurrent"], 8)
        self.assertFalse(scaled["productionUnboundRepairAdmission"]["deploymentsAllowed"])
        self.assertEqual(scaled["isolatedPromotionAdmission"]["maxConcurrent"], 1)

    def test_unbound_release_does_not_turn_total_open_prs_into_a_fleet_hold(self):
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green", "deployedSha": "b" * 7}
        signals["queue"] = {
            "repository": "JovieInc/Jovie",
            "status": "known",
            "eligiblePrs": 400,
            "greenReadyPrs": 14,
            "target": 15,
            "laneCapacity": lane_capacity(14),
        }

        receipt = self.evaluate(signals)

        self.assertEqual(receipt["state"], "AMBER")
        self.assertEqual(receipt["promotionMode"], "hold-intake")
        self.assertEqual(
            {reason["layer"] for reason in receipt["reasons"]}, {"promotion"}
        )
        self.assertTrue(receipt["workAdmission"]["allowed"])
        self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])
        self.assertTrue(receipt["remediationAdmission"]["localAllowed"])
        self.assertTrue(receipt["remediationAdmission"]["pushAllowed"])
        self.assertTrue(receipt["alreadyAdmittedCohort"]["newIntakeAllowed"])
        self.assertTrue(receipt["deploymentAdmission"]["allowed"])
        self.assertFalse(receipt["promotionAdmission"]["allowed"])

    def test_same_prefix_different_commit_never_binds(self):
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {
            "status": "green",
            "deployedSha": MAIN_SHA[:7] + "f" * 33,
        }
        receipt = self.evaluate(signals)

        self.assertFalse(receipt["promotionAdmission"]["allowed"])
        self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])
        self.assertTrue(receipt["deploymentAdmission"]["allowed"])

    def test_cli_allows_catchup_deployment_while_promotion_stays_closed(self):
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green", "deployedSha": "b" * 7}

        deployment_exit, deployment_stdout, _ = run_main(
            [str(GATE), "--consumer", "deployment", "--dry-run"], signals
        )
        promotion_exit, promotion_stdout, _ = run_main(
            [str(GATE), "--consumer", "promotion", "--dry-run"], signals
        )

        self.assertEqual(deployment_exit, 0)
        self.assertTrue(json.loads(deployment_stdout)["deploymentAdmission"]["allowed"])
        self.assertEqual(promotion_exit, 2)
        self.assertFalse(json.loads(promotion_stdout)["promotionAdmission"]["allowed"])

    def test_missing_deployed_sha_fails_closed(self):
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green"}
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["state"], "AMBER")
        self.assertFalse(receipt["promotionAdmission"]["allowed"])
        self.assertFalse(receipt["deploymentAdmission"]["allowed"])
        self.assertFalse(receipt["productionUnboundRepairAdmission"]["allowed"])
        self.assertIn(
            "production-deployment-unbound",
            {reason["code"] for reason in receipt["reasons"]},
        )

    def test_missing_main_sha_fails_closed(self):
        signals = dict(GREEN_SIGNALS)
        signals["main"] = {"status": "green"}
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["state"], "AMBER")
        self.assertFalse(receipt["promotionAdmission"]["allowed"])
        self.assertFalse(receipt["deploymentAdmission"]["allowed"])

    def test_short_deployed_sha_never_binds(self):
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green", "deployedSha": "a3e"}
        receipt = self.evaluate(signals)
        self.assertFalse(receipt["promotionAdmission"]["allowed"])
        self.assertFalse(receipt["deploymentAdmission"]["allowed"])

    def test_malformed_deployed_sha_never_authorizes_deployment(self):
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green", "deployedSha": "not-a-sha"}
        receipt = self.evaluate(signals)
        self.assertFalse(receipt["promotionAdmission"]["allowed"])
        self.assertFalse(receipt["deploymentAdmission"]["allowed"])

    def test_queue_blocker_does_not_deadlock_current_main_deployment(self):
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green", "deployedSha": "b" * 7}
        signals["queue"] = {
            "repository": "JovieInc/Jovie",
            "status": "known",
            "eligiblePrs": 6,
            "greenReadyPrs": 1,
            "target": 15,
        }
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["state"], "AMBER")
        self.assertFalse(receipt["promotionAdmission"]["allowed"])
        self.assertTrue(receipt["deploymentAdmission"]["allowed"])

    def test_above_target_queue_remains_drainable_when_health_is_green(self):
        signals = dict(GREEN_SIGNALS)
        signals["queue"] = {
            "repository": "JovieInc/Jovie",
            "status": "known",
            "eligiblePrs": 40,
            "greenReadyPrs": 15,
            "target": 15,
        }

        receipt = self.evaluate(signals)

        self.assertEqual(receipt["state"], "GREEN")
        self.assertTrue(receipt["promotionAdmission"]["allowed"])
        self.assertFalse(receipt["workAdmission"]["newIssueLeaseAllowed"])
        queued = dict(receipt["signals"]["queue"])
        self.assertIn("blockedSince", queued)
        queued.pop("blockedSince")
        self.assertEqual(queued, signals["queue"])
        self.assertNotIn(
            "queue-above-target",
            {reason["code"] for reason in receipt["reasons"]},
        )

        signals["queue"]["greenReadyPrs"] = 14
        signals["queue"]["laneCapacity"] = lane_capacity(14)
        one_landed = self.evaluate(signals)
        self.assertTrue(one_landed["workAdmission"]["newIssueLeaseAllowed"])

    def test_malformed_queue_does_not_freeze_a_bound_green_factory(self):
        signals = dict(GREEN_SIGNALS)
        signals["queue"] = {"status": "known"}

        receipt = self.evaluate(signals)

        self.assertEqual(receipt["state"], "GREEN")
        self.assertEqual(receipt["promotionMode"], "normal")
        self.assertTrue(receipt["promotionAdmission"]["allowed"])
        self.assertNotIn(
            "queue-unknown",
            {reason["code"] for reason in receipt["reasons"]},
        )

    def test_malformed_queue_keeps_unbound_production_in_hold_intake(self):
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green", "deployedSha": "b" * 40}
        signals["queue"] = {"status": "known"}

        receipt = self.evaluate(signals)

        self.assertEqual(receipt["state"], "AMBER")
        self.assertEqual(receipt["promotionMode"], "hold-intake")
        self.assertNotIn(
            "queue-unknown",
            {reason["code"] for reason in receipt["reasons"]},
        )
        self.assertEqual(
            {reason["code"] for reason in receipt["reasons"]},
            {"production-deployment-unbound"},
        )

    def test_contained_runtime_does_not_freeze_qualified_source_promotion(self):
        for deployed_sha in (MAIN_SHA, "b" * 40):
            with self.subTest(deployed_sha=deployed_sha):
                signals = dict(GREEN_SIGNALS)
                signals["production"] = {"status": "green", "deployedSha": deployed_sha}
                signals["controller"] = {"status": "failed", "detail": "connection refused"}
                signals["queue"] = {"status": "unknown", "detail": "gh pr list exit 1"}
                signals["closureHealth"] = {
                    **GREEN_SIGNALS["closureHealth"],
                    "status": "red", "newIssueIntakeAllowed": False,
                    "reasons": ["closure-observation-unknown"],
                }
                signals["concurrencyEvidence"] = {
                    **GREEN_SIGNALS["concurrencyEvidence"],
                    "source": "untrusted-capacity-source",
                }
                receipt = self.evaluate(signals)
                self.assertEqual(receipt["promotionMode"], "hold-intake")
                self.assertTrue(receipt["alreadyAdmittedCohort"]["preserve"])
                self.assertFalse(receipt["workAdmission"]["newIssueLeaseAllowed"])
                self.assertFalse(receipt["workAdmission"]["newImplementationAllowed"])
                self.assertFalse(receipt["deploymentAdmission"]["allowed"])
                self.assertFalse(receipt["remediationAdmission"]["pushAllowed"])
                self.assertFalse(receipt["concurrency"]["gem"]["newMutationAllowed"])
                self.assertFalse(receipt["productionUnboundRepairAdmission"]["allowed"])

    def test_runtime_hold_does_not_override_unknown_source_or_integrity(self):
        for key, value in (
            ("main", {"status": "unknown"}),
            ("controller", {"status": "unknown"}),
            ("production", {"status": "unknown"}),
            ("integrity", {"status": "active", "reason": next(iter(MODULE.SEVERE_REASONS))}),
            ("independentReview", {**GREEN_SIGNALS["independentReview"], "headSha": "b" * 40}),
        ):
            with self.subTest(signal=key):
                signals = dict(GREEN_SIGNALS)
                signals["controller"] = {"status": "failed"}
                signals["production"] = {"status": "green", "deployedSha": "b" * 40}
                signals[key] = value
                receipt = self.evaluate(signals)
                self.assertEqual(receipt["promotionMode"], "blocked")
                self.assertFalse(receipt["promotionAdmission"]["allowed"])
                self.assertFalse(receipt["deploymentAdmission"]["allowed"])

    def test_controller_failure_blocks_deployment(self):
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green", "deployedSha": "b" * 7}
        signals["controller"] = {"status": "failed"}
        receipt = self.evaluate(signals)
        self.assertFalse(receipt["deploymentAdmission"]["allowed"])

    def test_controller_failure_allows_qualified_source_admission(self):
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green", "deployedSha": "b" * 7}
        signals["controller"] = {"status": "failed"}

        receipt = self.evaluate(signals)

        self.assertEqual(receipt["state"], "AMBER")
        self.assertEqual(receipt["promotionMode"], "hold-intake")
        self.assertFalse(receipt["promotionAdmission"]["allowed"])
        self.assertFalse(receipt["deploymentAdmission"]["allowed"])
        self.assertEqual(
            receipt["controllerRepairAdmission"],
            {
                "allowed": False,
                "condition": None,
                "mainSha": None,
                "deployedSha": None,
                "scope": "github-approved-exact-repository-pr-head-main-path-set",
                "maxConcurrent": 0,
                "deploymentsAllowed": False,
                "runtimeActivationAllowed": False,
                "authority": "canonical-merge-queue-controller",
            },
        )
        self.assertEqual(
            receipt["alreadyAdmittedCohort"],
            {
                "preserve": True,
                "newIntakeAllowed": False,
                "semantics": "preserve-cohort-and-stop-new-implementation-intake",
            },
        )

    def test_controller_repair_admission_fails_closed_on_unknown_or_extra_fault(self):
        for controller, production in (
            ({"status": "unknown"}, {"status": "green", "deployedSha": "b" * 7}),
            ({"status": "failed"}, {"status": "red"}),
        ):
            with self.subTest(controller=controller, production=production):
                signals = dict(GREEN_SIGNALS)
                signals["controller"] = controller
                signals["production"] = production
                receipt = self.evaluate(signals)
                self.assertEqual(receipt["promotionMode"], "blocked")
                self.assertFalse(receipt["controllerRepairAdmission"]["allowed"])
                self.assertFalse(receipt["controllerRepairAdmission"]["deploymentsAllowed"])
                self.assertFalse(
                    receipt["controllerRepairAdmission"]["runtimeActivationAllowed"]
                )

    def test_controller_repair_admission_requires_current_independent_review(self):
        signals = dict(GREEN_SIGNALS)
        signals["controller"] = {"status": "failed"}
        signals["independentReview"] = {
            **GREEN_SIGNALS["independentReview"],
            "headSha": "b" * 40,
        }

        receipt = self.evaluate(signals)

        self.assertEqual(receipt["promotionMode"], "blocked")
        self.assertFalse(receipt["controllerRepairAdmission"]["allowed"])

    def test_red_production_keeps_the_isolated_exception(self):
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "red"}
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["state"], "AMBER")
        self.assertEqual(receipt["promotionMode"], "isolated-only")
        self.assertTrue(receipt["isolatedPromotionAdmission"]["allowed"])
        self.assertFalse(receipt["isolatedPromotionAdmission"]["deploymentsAllowed"])
        self.assertFalse(receipt["deploymentAdmission"]["allowed"])

    def test_unbound_production_plus_queue_gap_stays_hold_intake(self):
        signals = dict(GREEN_SIGNALS)
        signals["production"] = {"status": "green", "deployedSha": "b" * 7}
        signals["queue"] = {"status": "known"}
        receipt = self.evaluate(signals)
        self.assertEqual(receipt["state"], "AMBER")
        self.assertEqual(receipt["promotionMode"], "hold-intake")
        self.assertTrue(receipt["alreadyAdmittedCohort"]["preserve"])
        self.assertNotIn(
            "queue-unknown",
            {reason["code"] for reason in receipt["reasons"]},
        )


class QueueSnapshotIsolationTests(unittest.TestCase):
    NOW = MODULE.datetime(2026, 9, 17, 18, 30, tzinfo=MODULE.UTC)

    def completed(self, payload: list[dict[str, object]]) -> subprocess.CompletedProcess[str]:
        return subprocess.CompletedProcess(
            args=["gh"], returncode=0, stdout=json.dumps(payload), stderr=""
        )

    def test_fleet_sidecar_keeps_jovie_singleton_and_namespaces_other_repos(self):
        from gem_gate_contract import fleet_sidecar_filename, fleet_sidecar_path

        state_dir = pathlib.Path("/tmp/gem/state/gem-priority-gate")
        jovie = fleet_sidecar_path(state_dir, "JovieInc/Jovie", "queue-snapshot.json")
        alias = fleet_sidecar_path(state_dir, "ItsTimWhite/Jovie", "queue-snapshot.json")
        lyb = fleet_sidecar_path(state_dir, "JovieInc/LogYourBody", "queue-snapshot.json")
        self.assertEqual(jovie, pathlib.Path("/tmp/gem/state/queue-snapshot.json"))
        self.assertEqual(alias, jovie)
        self.assertNotEqual(lyb, jovie)
        self.assertEqual(lyb.parent, jovie.parent)
        self.assertTrue(lyb.name.startswith("queue-snapshot-"))
        self.assertTrue(lyb.name.endswith(".json"))
        self.assertNotEqual(
            fleet_sidecar_filename("queue-snapshot.json", "foo/bar-baz"),
            fleet_sidecar_filename("queue-snapshot.json", "foo-bar/baz"),
        )

    def test_parallel_repo_queue_writes_do_not_clobber_the_jovie_singleton(self):
        from gem_gate_contract import fleet_sidecar_path

        jovie_prs = [
            {
                "number": number,
                "isDraft": False,
                "labels": [],
                "mergeStateStatus": "CLEAN" if number <= 4 else "BLOCKED",
            }
            for number in range(1, 47)
        ]
        lyb_prs = [
            {
                "number": number,
                "isDraft": False,
                "labels": [],
                "mergeStateStatus": "BLOCKED",
            }
            for number in range(1, 10)
        ]
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "gem-priority-gate"
            state_dir.mkdir()
            jovie_path = fleet_sidecar_path(state_dir, "JovieInc/Jovie", "queue-snapshot.json")
            lyb_path = fleet_sidecar_path(state_dir, "JovieInc/LogYourBody", "queue-snapshot.json")
            with mock.patch.object(
                MODULE.subprocess, "run", return_value=self.completed(jovie_prs)
            ):
                jovie = MODULE.observe_queue(
                    "JovieInc/Jovie", 16, snapshot_path=jovie_path, now=self.NOW
                )
            with mock.patch.object(
                MODULE.subprocess, "run", return_value=self.completed(lyb_prs)
            ):
                lyb = MODULE.observe_queue(
                    "JovieInc/LogYourBody", 16, snapshot_path=lyb_path, now=self.NOW
                )
            jovie_written = json.loads(jovie_path.read_text(encoding="utf-8"))
            lyb_written = json.loads(lyb_path.read_text(encoding="utf-8"))

        self.assertEqual(jovie_path.name, "queue-snapshot.json")
        self.assertNotEqual(lyb_path, jovie_path)
        self.assertEqual(jovie["eligiblePrs"], 46)
        self.assertEqual(jovie["greenReadyPrs"], 4)
        self.assertEqual(lyb["eligiblePrs"], 9)
        self.assertEqual(lyb["greenReadyPrs"], 0)
        self.assertEqual(jovie_written["repository"], "JovieInc/Jovie")
        self.assertEqual(jovie_written["eligiblePrs"], 46)
        self.assertEqual(jovie_written["greenReadyPrs"], 4)
        self.assertEqual(lyb_written["repository"], "JovieInc/LogYourBody")
        self.assertEqual(lyb_written["eligiblePrs"], 9)
        self.assertEqual(lyb_written["greenReadyPrs"], 0)

    def test_foreign_repo_cannot_write_the_jovie_singleton_snapshot(self):
        with tempfile.TemporaryDirectory() as tmp:
            singleton = pathlib.Path(tmp) / "queue-snapshot.json"
            singleton.write_text(
                json.dumps(
                    {
                        "schema": "jovie-queue-snapshot/v2",
                        "repository": "JovieInc/Jovie",
                        "status": "known",
                        "eligiblePrs": 46,
                        "greenReadyPrs": 4,
                    }
                ),
                encoding="utf-8",
            )
            before = singleton.read_text(encoding="utf-8")
            observed = MODULE.observe_queue(
                "JovieInc/LogYourBody",
                16,
                snapshot_path=singleton,
                now=self.NOW,
            )
            self.assertEqual(observed["status"], "unknown")
            self.assertEqual(observed["repository"], "JovieInc/LogYourBody")
            self.assertIn("refusing to use queue-snapshot.json", observed["error"])
            self.assertEqual(singleton.read_text(encoding="utf-8"), before)
            with self.assertRaisesRegex(ValueError, "refusing to use queue-snapshot.json"):
                MODULE.write_queue_snapshot(
                    singleton,
                    {
                        "schema": "jovie-queue-snapshot/v2",
                        "repository": "JovieInc/LogYourBody",
                        "status": "known",
                        "eligiblePrs": 9,
                        "greenReadyPrs": 0,
                    },
                )
            self.assertEqual(singleton.read_text(encoding="utf-8"), before)
            with self.assertRaisesRegex(ValueError, "must name its repository"):
                MODULE.write_queue_snapshot(
                    singleton,
                    {"schema": "jovie-queue-snapshot/v2", "status": "known"},
                )

    def test_observe_signals_routes_sidecars_per_repository(self):
        from gem_gate_contract import fleet_sidecar_path

        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "gem-priority-gate"
            state_dir.mkdir()
            captured: dict[str, pathlib.Path] = {}

            def capture_queue(*_args: object, **kwargs: object) -> dict[str, object]:
                captured["queue"] = kwargs["snapshot_path"]  # type: ignore[assignment]
                return {"status": "unknown", "repository": "JovieInc/LogYourBody"}

            def capture_controller(*_args: object, **kwargs: object) -> dict[str, object]:
                captured["controller"] = kwargs["snapshot_path"]  # type: ignore[assignment]
                return {"status": "failed"}

            def capture_review(path: pathlib.Path, *_args: object, **_kwargs: object) -> dict[str, object]:
                captured["review"] = path
                return {"accepted": False, "reason": "independent-review-receipt-missing"}

            args = argparse.Namespace(
                repo="JovieInc/LogYourBody",
                state_dir=state_dir,
                queue_target=15,
                production_url="https://example.test/health",
                symphony_url="http://127.0.0.1:4041/api/v1/state",
                lease_guard_bin="/bin/false",
                integrity_receipt=None,
                concurrency_evidence=None,
                independent_review_receipt=None,
            )
            with (
                mock.patch.object(
                    MODULE, "observe_main", return_value={"status": "unknown", "sha": "0" * 40}
                ),
                mock.patch.object(MODULE, "observe_concurrency", return_value={"accepted": False}),
                mock.patch.object(MODULE, "observe_closure_health", return_value={"lifecycleActions": []}),
                mock.patch.object(MODULE, "previous_closure_health", return_value=None),
                mock.patch.object(MODULE, "observe_production", return_value={"status": "unknown"}),
                mock.patch.object(MODULE, "observe_controller", side_effect=capture_controller),
                mock.patch.object(MODULE, "observe_integrity", return_value={"status": "invalid"}),
                mock.patch.object(MODULE, "observe_queue", side_effect=capture_queue),
                mock.patch.object(MODULE, "observe_ci_audit", return_value={}),
                mock.patch.object(
                    MODULE, "refresh_independent_review_receipt", side_effect=capture_review
                ),
                mock.patch.object(MODULE, "observe_lease", return_value={"status": "unknown"}),
            ):
                MODULE.observe_signals(args, self.NOW)
                self.assertEqual(
                    captured["queue"],
                    fleet_sidecar_path(state_dir, "JovieInc/LogYourBody", "queue-snapshot.json"),
                )
                self.assertEqual(
                    captured["controller"],
                    fleet_sidecar_path(
                        state_dir, "JovieInc/LogYourBody", "controller-snapshot.json"
                    ),
                )
                self.assertEqual(
                    captured["review"],
                    fleet_sidecar_path(
                        state_dir, "JovieInc/LogYourBody", "independent-review.json"
                    ),
                )
                self.assertNotEqual(captured["queue"].name, "queue-snapshot.json")
                args.repo = "JovieInc/Jovie"
                MODULE.observe_signals(args, self.NOW)
                self.assertEqual(
                    captured["queue"],
                    fleet_sidecar_path(state_dir, "JovieInc/Jovie", "queue-snapshot.json"),
                )
                self.assertEqual(captured["queue"].name, "queue-snapshot.json")
                self.assertEqual(captured["controller"].name, "controller-snapshot.json")
                self.assertEqual(captured["review"].name, "independent-review.json")


class IndependentReviewTests(unittest.TestCase):
    NOW = MODULE.datetime(2026, 8, 13, 12, 0, tzinfo=MODULE.UTC)

    def valid_review(self, **overrides: object) -> dict[str, object]:
        return {
            **GREEN_SIGNALS["independentReview"],
            "observedAt": MODULE.isoformat(self.NOW),
            **overrides,
        }

    def evaluate(self, review: object) -> dict[str, object]:
        signals = dict(GREEN_SIGNALS)
        signals["independentReview"] = review
        evidence = signals.get("concurrencyEvidence")
        if isinstance(evidence, dict):
            observed = MODULE.isoformat(self.NOW)
            signals["concurrencyEvidence"] = {
                **evidence,
                "observedAt": observed,
                "acceptedEvidence": [
                    {**proof, "completedAt": observed}
                    for proof in evidence.get("acceptedEvidence", [])
                ],
            }
        queue = signals.get("queue")
        if isinstance(queue, dict):
            signals["queue"] = {
                **queue,
                "laneCapacity": lane_capacity(
                    int(queue.get("greenReadyPrs", 0)),
                    int(queue.get("target", 15)),
                    self.NOW,
                ),
            }
        return MODULE.evaluate(signals, MODULE.isoformat(self.NOW))

    def test_valid_receipt_is_exact_head_and_explicitly_authorized(self):
        receipt = self.evaluate(self.valid_review())

        self.assertEqual(receipt["state"], "GREEN")
        self.assertTrue(receipt["reviewAdmission"]["allowed"])
        self.assertEqual(receipt["reviewAdmission"]["authority"], "Gem")
        self.assertEqual(receipt["reviewAdmission"]["scope"], "exact-main-head")
        self.assertEqual(receipt["reviewAdmission"]["headSha"], MAIN_SHA)
        self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])
        self.assertTrue(receipt["promotionAdmission"]["allowed"])

    def test_missing_receipt_blocks_promotion_but_keeps_isolated_leasing_live(self):
        receipt = self.evaluate(None)

        self.assertEqual(receipt["state"], "AMBER")
        self.assertFalse(receipt["reviewAdmission"]["allowed"])
        self.assertEqual(
            receipt["reviewAdmission"]["reason"],
            "independent-review-receipt-missing",
        )
        self.assertTrue(receipt["workAdmission"]["allowed"])
        self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])
        self.assertFalse(receipt["promotionAdmission"]["allowed"])
        self.assertTrue(receipt["deploymentAdmission"]["allowed"])
        self.assertTrue(receipt["remediationAdmission"]["localAllowed"])
        self.assertTrue(receipt["remediationAdmission"]["pushAllowed"])
        self.assertEqual(receipt["remediationAdmission"]["maxConcurrent"], 4)

    def test_malformed_stale_future_and_wrong_head_receipts_fail_closed(self):
        cases = (
            ({"schema": MODULE.INDEPENDENT_REVIEW_SCHEMA}, "independent-review-receipt-malformed"),
            (
                self.valid_review(
                    observedAt=MODULE.isoformat(
                        self.NOW - MODULE.RECEIPT_STALE_AFTER - MODULE.timedelta(seconds=1)
                    )
                ),
                "independent-review-receipt-stale",
            ),
            (
                self.valid_review(
                    observedAt=MODULE.isoformat(self.NOW + MODULE.timedelta(seconds=59))
                ),
                "independent-review-receipt-future",
            ),
            (
                self.valid_review(reviewer="Symphony Agent"),
                "independent-review-receipt-malformed",
            ),
            (
                self.valid_review(headSha="b" * 40),
                "independent-review-head-mismatch",
            ),
        )
        for review, reason in cases:
            with self.subTest(reason=reason):
                receipt = self.evaluate(review)
                self.assertFalse(receipt["reviewAdmission"]["allowed"])
                self.assertEqual(receipt["reviewAdmission"]["reason"], reason)
                self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])
                self.assertFalse(receipt["promotionAdmission"]["allowed"])

    def test_review_does_not_bypass_bounded_concurrency_evidence(self):
        signals = dict(GREEN_SIGNALS)
        signals["queue"] = {
            **GREEN_SIGNALS["queue"],
            "laneCapacity": lane_capacity(observed_at=self.NOW),
        }
        signals["independentReview"] = self.valid_review()
        signals["concurrencyEvidence"] = capacity_evidence(
            8, MODULE.isoformat(self.NOW)
        )
        receipt = MODULE.evaluate(signals, MODULE.isoformat(self.NOW))

        self.assertTrue(receipt["reviewAdmission"]["allowed"])
        self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])
        self.assertEqual(receipt["remediationAdmission"]["maxConcurrent"], 8)

    def test_refresh_writes_receipt_only_when_main_release_ready_is_green(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "independent-review.json"
            main = {
                "status": "green",
                "sha": MAIN_SHA,
                "sourceGate": {
                    "name": "Main Release Ready",
                    "status": "completed",
                    "conclusion": "success",
                    "completedAt": "2026-08-13T12:00:00Z",
                },
            }
            observed = MODULE.refresh_independent_review_receipt(path, main, self.NOW)
            written = json.loads(path.read_text(encoding="utf-8"))

        self.assertTrue(observed["accepted"])
        self.assertEqual(observed["reason"], "fresh-exact-head-independent-review")
        self.assertEqual(written["headSha"], MAIN_SHA)
        self.assertEqual(written["authority"], "Gem")
        self.assertEqual(written["reviewer"], "Gem")
        self.assertTrue(written["reviewId"].startswith("main-release-ready:"))
        verdict = MODULE.validate_independent_review(written, MAIN_SHA, self.NOW)
        self.assertTrue(verdict["accepted"], verdict)

    def test_refresh_does_not_write_when_main_is_red(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "independent-review.json"
            observed = MODULE.refresh_independent_review_receipt(
                path,
                {"status": "red", "sha": MAIN_SHA},
                self.NOW,
            )
            self.assertFalse(path.exists())
        self.assertFalse(observed["accepted"])
        self.assertEqual(observed["reason"], "independent-review-receipt-missing")

    def test_unbound_production_plus_fresh_review_is_hold_intake(self):
        signals = dict(GREEN_SIGNALS)
        signals["queue"] = {
            **GREEN_SIGNALS["queue"],
            "laneCapacity": lane_capacity(observed_at=self.NOW),
        }
        signals["production"] = {"status": "green", "deployedSha": "b" * 40}
        signals["independentReview"] = self.valid_review()
        signals["concurrencyEvidence"] = capacity_evidence(
            4, MODULE.isoformat(self.NOW)
        )
        receipt = MODULE.evaluate(signals, MODULE.isoformat(self.NOW))
        self.assertEqual(receipt["promotionMode"], "hold-intake")
        self.assertTrue(receipt["reviewAdmission"]["allowed"])
        self.assertFalse(receipt["promotionAdmission"]["allowed"])
        self.assertTrue(receipt["workAdmission"]["newIssueLeaseAllowed"])


class SemanticReadbackTests(unittest.TestCase):
    def test_exact_persisted_receipt_passes(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            receipt = MODULE.evaluate(dict(GREEN_SIGNALS), MODULE.isoformat(MODULE.utc_now()))
            MODULE.write_receipt(receipt, state_dir)
            MODULE.verify_persisted_receipt(state_dir, receipt)

    def test_same_timestamp_semantic_mutation_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            receipt = MODULE.evaluate(dict(GREEN_SIGNALS), MODULE.isoformat(MODULE.utc_now()))
            MODULE.write_receipt(receipt, state_dir)
            mutated = dict(receipt)
            mutated["state"] = "RED"
            (state_dir / "latest.json").write_text(
                json.dumps(mutated, indent=2, sort_keys=True) + "\n", encoding="utf-8"
            )
            with self.assertRaises(ValueError):
                MODULE.verify_persisted_receipt(state_dir, receipt)


class HoldOrderingTests(unittest.TestCase):
    def receipt(self) -> dict[str, object]:
        return MODULE.evaluate(dict(GREEN_SIGNALS), MODULE.isoformat(MODULE.utc_now()))

    def test_hold_failure_publishes_no_receipt(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            # Block the hold path: a directory where the hold file belongs.
            (pathlib.Path(tmp) / ".gem-ship-paused-pr-queue").mkdir()
            with self.assertRaises(OSError):
                MODULE.write_receipt(self.receipt(), state_dir)
            self.assertFalse((state_dir / "latest.json").exists())

    def test_publish_failure_leaves_no_partial_green_authority(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            state_dir.mkdir(parents=True)
            # Block the receipt path so the publish fails after the hold commit.
            (state_dir / "latest.json").mkdir()
            with self.assertRaises(OSError):
                MODULE.write_receipt(self.receipt(), state_dir)
            # The hold was committed first; no fresh receipt was published.
            self.assertTrue((state_dir / "latest.json").is_dir())
            hold = json.loads(
                (pathlib.Path(tmp) / ".gem-ship-paused-pr-queue").read_text(encoding="utf-8")
            )
            self.assertEqual(hold["schema"], "gem-direct-pickup-hold/v1")


class WriterOrderingTests(unittest.TestCase):
    def test_observation_happens_before_the_writer_lock(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            order: list[str] = []
            real_acquire = MODULE.acquire_writer_lock

            def record_observe(_args, _now):
                order.append("observe")
                return dict(GREEN_SIGNALS)

            def record_acquire(*args, **kwargs):
                order.append("lock")
                return real_acquire(*args, **kwargs)

            with (
                mock.patch.object(
                    sys, "argv", [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"]
                ),
                mock.patch.object(MODULE, "observe_signals", side_effect=record_observe),
                mock.patch.object(MODULE, "acquire_writer_lock", side_effect=record_acquire),
                contextlib.redirect_stdout(io.StringIO()),
                contextlib.redirect_stderr(io.StringIO()),
            ):
                exit_code = MODULE.main()

            self.assertEqual(exit_code, 0)
            self.assertEqual(order, ["observe", "lock"])

    def test_newer_persisted_receipt_is_never_overwritten(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            state_dir.mkdir(parents=True)
            future = MODULE.utc_now() + MODULE.timedelta(minutes=5)
            newer = MODULE.evaluate(dict(GREEN_SIGNALS), MODULE.isoformat(future))
            (state_dir / "latest.json").write_text(
                json.dumps(newer, indent=2, sort_keys=True) + "\n", encoding="utf-8"
            )

            exit_code, stdout, _stderr = run_main(
                [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"]
            )

            self.assertEqual(exit_code, 0)
            # The fresher authority is adopted verbatim, not downgraded.
            self.assertEqual(json.loads(stdout), json.loads(json.dumps(newer)))
            persisted = json.loads((state_dir / "latest.json").read_text(encoding="utf-8"))
            self.assertEqual(persisted["observedAt"], MODULE.isoformat(future))


class ScheduledFreshnessTests(unittest.TestCase):
    def run_at(self, state_dir: pathlib.Path, moment) -> tuple[int, str, str]:
        stdout = io.StringIO()
        stderr = io.StringIO()
        signals = dict(GREEN_SIGNALS)
        signals["independentReview"] = {
            **signals["independentReview"],
            "observedAt": MODULE.isoformat(moment),
        }
        with (
            mock.patch.object(
                sys, "argv", [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"]
            ),
            mock.patch.object(MODULE, "observe_signals", return_value=signals),
            mock.patch.object(MODULE, "utc_now", return_value=moment),
            contextlib.redirect_stdout(stdout),
            contextlib.redirect_stderr(stderr),
        ):
            exit_code = MODULE.main()
        return exit_code, stdout.getvalue(), stderr.getvalue()

    def test_scheduled_refresh_keeps_receipt_fresh_without_repo_events(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            t0 = MODULE.datetime(2026, 8, 13, 12, 0, tzinfo=MODULE.UTC)

            exit_code, _stdout, _stderr = self.run_at(state_dir, t0)
            self.assertEqual(exit_code, 0)

            # Advance past the 10-minute consumer window with no GitHub event;
            # the scheduled refresh lane is the only writer that can fire.
            t1 = t0 + MODULE.timedelta(minutes=15)
            exit_code, _stdout, stderr = self.run_at(state_dir, t1)

            self.assertEqual(exit_code, 0)
            self.assertIn("stale", stderr)
            persisted = json.loads((state_dir / "latest.json").read_text(encoding="utf-8"))
            self.assertEqual(persisted["observedAt"], MODULE.isoformat(t1))
            self.assertLess(
                t1 - MODULE.parse_time(persisted["observedAt"]),
                MODULE.RECEIPT_STALE_AFTER,
            )


def _gh_completed(command: list[str], stdout: str = "", stderr: str = "", code: int = 0):
    return subprocess.CompletedProcess(command, code, stdout, stderr)


class GitHubConditionalGetTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.cache = pathlib.Path(self.tmp.name)
        self.env = mock.patch.dict(os.environ, {"FLEET_GATE_HTTP_CACHE": str(self.cache)})
        self.env.start()
        self.addCleanup(self.env.stop)

    def test_revalidates_with_if_none_match_and_returns_the_cached_body(self):
        included = 'HTTP/2.0 200 OK\r\nEtag: W/"aa"\r\n\r\n{"sha":"abc"}\n'
        calls = []

        def run(command, **_kwargs):
            calls.append(command)
            if len(calls) == 1:
                return _gh_completed(command, included)
            return _gh_completed(command, 'HTTP/2.0 304 Not Modified\nEtag: "aa"\n\n', "gh: HTTP 304\n", 1)

        with mock.patch.object(MODULE.subprocess, "run", side_effect=run):
            first = MODULE.gh_json("JovieInc/Jovie", "branches/main")
            second = MODULE.gh_json("JovieInc/Jovie", "branches/main")

        self.assertEqual(first, {"sha": "abc"})
        self.assertEqual(second, {"sha": "abc"})
        self.assertNotIn("-H", calls[0])
        self.assertIn('If-None-Match: W/"aa"', calls[1])

    def test_unsolicited_304_refetches_without_a_validator(self):
        calls = []

        def run(command, **_kwargs):
            calls.append(list(command))
            if len(calls) == 1:
                return _gh_completed(command, "HTTP/2.0 304 Not Modified\n\n", "gh: HTTP 304\n", 1)
            return _gh_completed(command, 'HTTP/2.0 200 OK\nEtag: "bb"\n\n{"ok":true}\n')

        with mock.patch.object(MODULE.subprocess, "run", side_effect=run):
            value = MODULE.gh_json("JovieInc/Jovie", "commits/abc/status")

        self.assertEqual(value, {"ok": True})
        self.assertEqual(len(calls), 2)
        self.assertNotIn("-H", calls[1])

    def test_http_error_and_non_object_keep_the_old_failure_modes(self):
        with (
            mock.patch.object(
                MODULE.subprocess,
                "run",
                return_value=_gh_completed(
                    ["gh", "api", "--include", "repos/JovieInc/Jovie/branches/main"],
                    "HTTP/2.0 500\n\n",
                    "gh: HTTP 500\n",
                    1,
                ),
            ) as run,
            mock.patch.object(MODULE.time, "sleep") as sleep,
        ):
            with self.assertRaises(subprocess.CalledProcessError):
                MODULE.gh_json("JovieInc/Jovie", "branches/main")
        self.assertEqual(run.call_count, MODULE.GH_TRANSIENT_OBSERVATION_ATTEMPTS)
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [1, 2])

        with (
            mock.patch.object(
                MODULE.subprocess,
                "run",
                return_value=_gh_completed(
                    ["gh", "api", "--include", "repos/JovieInc/Jovie/branches/main"],
                    "HTTP/2.0 200 OK\nEtag: W/\"cc\"\n\n[]\n",
                ),
            ) as run,
            mock.patch.object(MODULE.time, "sleep") as sleep,
        ):
            with self.assertRaises(ValueError):
                MODULE.gh_json("JovieInc/Jovie", "branches/main")
        self.assertEqual(run.call_count, 1)
        sleep.assert_not_called()

    def test_gh_json_does_not_retry_client_errors(self):
        with (
            mock.patch.object(
                MODULE.subprocess,
                "run",
                return_value=_gh_completed(
                    ["gh", "api", "--include", "repos/JovieInc/Jovie/branches/main"],
                    "HTTP/2.0 404 Not Found\r\n\r\n{}\n",
                    "gh: Not Found (HTTP 404)\n",
                    1,
                ),
            ) as run,
            mock.patch.object(MODULE.time, "sleep") as sleep,
        ):
            with self.assertRaises(subprocess.CalledProcessError):
                MODULE.gh_json("JovieInc/Jovie", "branches/main")
        self.assertEqual(run.call_count, 1)
        sleep.assert_not_called()

    def test_gh_json_retries_a_network_timeout_once(self):
        timeout = subprocess.TimeoutExpired(["gh", "api"], 20)
        ok = _gh_completed(
            ["gh"],
            'HTTP/2.0 200 OK\r\n\r\n{"ok":true}\n',
        )
        with (
            mock.patch.object(MODULE.subprocess, "run", side_effect=[timeout, timeout, ok]) as run,
            mock.patch.object(MODULE.time, "sleep") as sleep,
        ):
            with self.assertRaises(subprocess.TimeoutExpired):
                MODULE.gh_json("JovieInc/Jovie", "branches/main")
        self.assertEqual(run.call_count, 2)
        sleep.assert_called_once_with(1)

        with (
            mock.patch.object(MODULE.subprocess, "run", side_effect=[timeout, ok]),
            mock.patch.object(MODULE.time, "sleep") as sleep,
        ):
            self.assertEqual(MODULE.gh_json("JovieInc/Jovie", "branches/main"), {"ok": True})
        sleep.assert_called_once_with(1)

    def test_old_gh_without_include_falls_back_to_a_plain_read(self):
        calls = []

        def run(command, **_kwargs):
            calls.append(list(command))
            if "--include" in command:
                return _gh_completed(command, "", "unknown flag: --include\n", 1)
            return _gh_completed(command, '{"sha":"plain"}\n')

        with mock.patch.object(MODULE.subprocess, "run", side_effect=run):
            self.assertEqual(
                MODULE.gh_json("JovieInc/Jovie", "branches/main"), {"sha": "plain"}
            )
        self.assertEqual(calls[1][:2], ["gh", "api"])
        self.assertNotIn("--include", calls[1])

    def test_cache_off_and_unwritable_cache_still_return_the_body(self):
        included = 'HTTP/2.0 200 OK\nEtag: W/"dd"\n\n{"sha":"live"}\n'
        with mock.patch.dict(os.environ, {"FLEET_GATE_HTTP_CACHE": "off"}):
            with mock.patch.object(
                MODULE.subprocess,
                "run",
                return_value=_gh_completed(["gh"], included),
            ):
                self.assertEqual(MODULE.gh_json("JovieInc/Jovie", "branches/main"), {"sha": "live"})
        self.assertEqual(list(self.cache.iterdir()), [])

        with mock.patch.object(MODULE, "_write_github_cache", side_effect=OSError("full")):
            with mock.patch.object(
                MODULE.subprocess,
                "run",
                return_value=_gh_completed(["gh"], included),
            ):
                self.assertEqual(MODULE.gh_json("JovieInc/Jovie", "branches/main"), {"sha": "live"})

    def test_default_cache_dir_follows_the_gem_workspace(self):
        with mock.patch.dict(os.environ, {"GEM_WORKSPACE": "/tmp/gem"}, clear=False):
            os.environ.pop("FLEET_GATE_HTTP_CACHE", None)
            directory = MODULE._github_http_cache_dir()
        self.assertEqual(
            directory,
            pathlib.Path("/tmp/gem/state/gem-priority-gate/github-http-cache"),
        )

    def test_rejects_a_malformed_validator(self):
        MODULE._write_github_cache(self.cache / "body", "*", '{"sha":"nope"}')
        self.assertFalse((self.cache / "body").exists())

    def test_ignores_a_corrupt_cache_and_a_plain_json_body(self):
        corrupt = MODULE._github_cache_path("JovieInc/Jovie", "branches/main")
        assert corrupt is not None
        corrupt.parent.mkdir(parents=True, exist_ok=True)
        corrupt.write_text('{"sha":"stale"}', encoding="utf-8")
        corrupt.with_name(corrupt.name + ".etag").write_text("not-an-etag\n", encoding="utf-8")
        calls = []

        def run(command, **_kwargs):
            calls.append(list(command))
            if len(calls) == 1:
                return _gh_completed(command, '{"sha":"fresh"}\n')
            if len(calls) == 2:
                return _gh_completed(command, "HTTP/2.0 OK\n\n{}", "bad status\n", 1)
            return _gh_completed(
                command,
                'HTTP/2.0 200 OK\nNotAHeader\nEtag: W/"ee"\n\n{"sha":"fresh"}\n',
            )

        with mock.patch.object(MODULE.subprocess, "run", side_effect=run):
            self.assertEqual(MODULE.gh_json("JovieInc/Jovie", "branches/main"), {"sha": "fresh"})
            with self.assertRaises(subprocess.CalledProcessError):
                MODULE.gh_json("JovieInc/Jovie", "branches/main")
            self.assertEqual(MODULE.gh_json("JovieInc/Jovie", "rate_limit"), {"sha": "fresh"})
        self.assertNotIn("-H", calls[0])

    def test_repeated_304_and_plain_fallback_array_fail_closed(self):
        def always_304(command, **_kwargs):
            return _gh_completed(command, "HTTP/2.0 304 Not Modified\n\n", "gh: HTTP 304\n", 1)

        with mock.patch.object(MODULE.subprocess, "run", side_effect=always_304):
            with self.assertRaises(subprocess.CalledProcessError):
                MODULE.gh_json("JovieInc/Jovie", "branches/main")

        def fallback_array(command, **_kwargs):
            if "--include" in command:
                return _gh_completed(command, "", "unknown flag: --include\n", 1)
            return _gh_completed(command, "[]\n")

        with mock.patch.object(MODULE.subprocess, "run", side_effect=fallback_array):
            with self.assertRaises(ValueError):
                MODULE.gh_json("JovieInc/Jovie", "branches/main")


class WorkflowContractTests(unittest.TestCase):
    WORKFLOWS = ROOT / ".github" / "workflows"

    def test_retired_autoenroll_cannot_write_fleet_receipts(self):
        self.assertFalse((self.WORKFLOWS / "merge-queue-autoenroll.yml").exists())
        refresh = (self.WORKFLOWS / "fleet-gate-refresh.yml").read_text(encoding="utf-8")
        self.assertIn("./.github/actions/evaluate-fleet-gate", refresh)
        self.assertIn(
            "dry-run: ${{ github.event_name == 'pull_request_target' && 'true' || 'false' }}",
            refresh,
        )
        wrapper = (ROOT / "scripts/fleet-gate/evaluate-fleet-gate.sh").read_text(encoding="utf-8")
        self.assertIn('--consumer "$consumer"', wrapper)
        self.assertIn('--request "$request"', wrapper)
        self.assertIn("fleet | deployment", wrapper)
        self.assertIn(AUTOENROLL_RECEIPT_JQ.split(" and\n")[0], wrapper)

    def test_production_controller_uses_exact_subject_deployment_admission(self):
        content = (self.WORKFLOWS / "production-controller.yml").read_text(encoding="utf-8")
        self.assertIn("./.github/actions/evaluate-fleet-gate", content)
        self.assertIn("consumer: deployment", content)
        # Staging completion binds this to the source CI push run's head_sha,
        # the same commit the controller used to read from workflow_run.
        self.assertIn(
            "expected-sha: ${{ fromJSON(needs.release-source.outputs.ci).head_sha }}",
            content,
        )
        source = (ROOT / ".github/scripts/staging-release-source.mjs").read_text(
            encoding="utf-8"
        )
        self.assertIn("exactRun(ci, repository, CI_PATH, 'push')", source)
        self.assertIn("ci.head_sha === completion.sha", source)
        self.assertIn("dry-run: 'false'", content)
        self.assertNotIn("python3 scripts/fleet-gate/gem-priority-gate.py", content)
        wrapper = (ROOT / "scripts/fleet-gate/evaluate-fleet-gate.sh").read_text(encoding="utf-8")
        self.assertIn(".deploymentAdmission.allowed", wrapper)
        self.assertIn("EXPECTED_SHA", wrapper)

    def test_refresh_is_event_driven_without_homemade_symphony_admission(self):
        content = (self.WORKFLOWS / "fleet-gate-refresh.yml").read_text(encoding="utf-8")
        # JOV-INV-042: no clock; the Gem lanes emitter keeps the receipt fresh.
        self.assertNotIn("\n  schedule:", content)
        self.assertNotIn("cron:", content)
        self.assertNotIn("# clock-class:", content)
        self.assertNotIn("steps.debounce", content)
        self.assertNotIn("pull_request_target:", content)
        self.assertNotIn("check_run:", content)
        self.assertNotIn("check_suite:", content)
        self.assertIn("workflow_run:\n    workflows: [CI]\n    types: [completed]\n    branches: [main]", content)
        self.assertNotIn("Production Marker Recovery]", content)
        self.assertIn("push:", content)
        self.assertIn("branches: [main]", content)
        self.assertIn("ref: main", content)
        self.assertIn("node-version: '24'", content)
        self.assertNotIn("node-version: '22'", content)
        self.assertIn("./.github/actions/evaluate-fleet-gate", content)
        # A future pull_request_target wake must stay a dry run (no live
        # latest.json write while the main gate is unfenced).
        self.assertIn(
            "dry-run: ${{ github.event_name == 'pull_request_target' && 'true' || 'false' }}",
            content,
        )
        self.assertIn("jovie-fixed", content)
        self.assertIn("cancel-in-progress: false", content)
        self.assertIn("group: fleet-gate-receipt", content)
        self.assertIn("--sweep", content)
        self.assertIn("fleet-gate-receipt", content)
        self.assertNotIn("FLEET_GATE_ALLOW_LIVE_PERSIST", content)
        action = (ROOT / ".github/actions/evaluate-fleet-gate/action.yml").read_text(
            encoding="utf-8"
        )
        self.assertNotIn("FLEET_GATE_ALLOW_LIVE_PERSIST=", action)
        self.assertNotIn("FLEET_GATE_ALLOW_LIVE_PERSIST:", action)
        wrapper = (ROOT / "scripts/fleet-gate/evaluate-fleet-gate.sh").read_text(
            encoding="utf-8"
        )
        self.assertIn("forcing dry-run", wrapper)
        self.assertIn("refuse-closed", wrapper)
        self.assertIn("live_persist_override_nonzero", wrapper)
        self.assertNotIn("FLEET_GATE_ALLOW_LIVE_PERSIST=1", wrapper)
        self.assertNotIn('FLEET_GATE_ALLOW_LIVE_PERSIST="1"', wrapper)
        self.assertNotIn("github.event.pull_request.merged != true", content)
        self.assertNotIn("github.event.label.name == 'hold'", content)
        self.assertNotIn("github.event.label.name == 'gated'", content)
        self.assertNotIn("github.event.label.name == 'queue-deferred'", content)
        self.assertNotIn("github.event.label.name == 'needs-human'", content)
        self.assertNotIn("github.event.label.name == 'needs-human-taste'", content)
        self.assertNotIn("github.event.label.name == 'no-auto'", content)
        self.assertNotIn("JOVIE_AGENT_PROFILE: no_agent", content)
        self.assertNotIn("scripts/backlog-orchestrator/run-backlog.sh", content)
        self.assertNotIn("symphony-event-admission-heartbeat/v1", content)
        self.assertIn("upstream OpenAI Symphony polling Linear directly", content)

    def test_stale_window_matches_the_consumer_fail_closed_window(self):
        gate_source = GATE.read_text(encoding="utf-8")
        python_minutes = re.search(
            r"RECEIPT_STALE_AFTER = timedelta\(minutes=(\d+)\)", gate_source
        )
        self.assertIsNotNone(python_minutes)
        admitter = (ROOT / "scripts" / "backlog-orchestrator" / "admitter.mjs").read_text(
            encoding="utf-8"
        )
        js_minutes = re.search(r"CONTROLLER_RECEIPT_MAX_AGE_MS = (\d+) \* 60 \* 1000", admitter)
        self.assertIsNotNone(js_minutes)
        self.assertEqual(python_minutes.group(1), js_minutes.group(1))


class AutoEnrollStubReceiptTests(unittest.TestCase):
    """JOV-5067: Auto-Enroll must skip on a schema-valid blocked receipt, not go red."""

    def test_legacy_stub_is_the_fail_closed_shape(self):
        self.assertFalse(receipt_satisfies_autoenroll(LEGACY_FLEET_GATE_STUB))
        self.assertFalse(jq_accepts_autoenroll_receipt(LEGACY_FLEET_GATE_STUB))

    def test_evaluation_failure_emits_schema_valid_blocked_receipt(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            with mock.patch.object(
                MODULE, "evaluate", side_effect=ValueError("no persisted receipt exists")
            ):
                exit_code, stdout, _stderr = run_main(
                    [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"]
                )

        receipt = json.loads(stdout)
        self.assertEqual(exit_code, 2)
        self.assertTrue(receipt_satisfies_autoenroll(receipt))
        self.assertTrue(jq_accepts_autoenroll_receipt(receipt))
        self.assertEqual(receipt["promotionMode"], "blocked")
        self.assertFalse(receipt["promotionAdmission"]["allowed"])
        self.assertFalse(receipt["isolatedPromotionAdmission"]["allowed"])
        self.assertEqual(
            receipt["concurrency"]["symphonyImplementation"],
            "event-driven-backpressure",
        )
        self.assertEqual(
            {reason["code"] for reason in receipt["reasons"]},
            {"gate-evaluation-failed"},
        )

    def test_unwritable_gem_workspace_keeps_the_live_receipt(self):
        with tempfile.TemporaryDirectory() as tmp:
            blocker = pathlib.Path(tmp) / "not-a-directory"
            blocker.write_text("nope", encoding="utf-8")
            state_dir = blocker / "state" / "gem-priority-gate"
            exit_code, stdout, stderr = run_main(
                [str(GATE), "--state-dir", str(state_dir), "--consumer", "fleet"]
            )

        receipt = json.loads(stdout)
        self.assertEqual(exit_code, 0)
        self.assertEqual(receipt["state"], "GREEN")
        self.assertTrue(receipt["promotionAdmission"]["allowed"])
        self.assertTrue(receipt_satisfies_autoenroll(receipt))
        self.assertTrue(jq_accepts_autoenroll_receipt(receipt))
        self.assertIn("live receipt not persisted", stderr)
        self.assertFalse(state_dir.exists())

    def test_failed_evaluation_receipt_helper_matches_autoenroll_jq(self):
        receipt = MODULE.failed_evaluation_receipt(OSError("Permission denied"))
        self.assertTrue(receipt_satisfies_autoenroll(receipt))
        self.assertTrue(jq_accepts_autoenroll_receipt(receipt))
        self.assertEqual(receipt["signals"]["main"]["sha"], MODULE.UNKNOWN_MAIN_SHA)
        self.assertEqual(receipt["signals"]["integrity"]["status"], "invalid")
        self.assertEqual(
            receipt["signals"]["closureHealth"]["stackHealth"]["repairActions"],
            [],
        )
        self.assertEqual(receipt["signals"]["closureHealth"]["repairActions"], [])

    def test_malformed_main_sha_is_rejected_without_a_jq_runtime_error(self):
        jq = shutil.which("jq")
        self.assertIsNotNone(jq)

        for malformed_sha in (None, 17, {"value": MAIN_SHA}):
            with self.subTest(malformed_sha=malformed_sha):
                receipt = MODULE.failed_evaluation_receipt(
                    OSError("Permission denied")
                )
                receipt["signals"]["main"]["sha"] = malformed_sha
                result = subprocess.run(
                    [jq, "-e", autoenroll_receipt_query()],
                    input=json.dumps(receipt),
                    capture_output=True,
                    text=True,
                    check=False,
                )

                self.assertEqual(result.returncode, 1)
                self.assertEqual(result.stderr, "")


class LeaseSignalTests(unittest.TestCase):
    """JOV-5031: the lease signal is additive and observation-only."""

    def write_guard(self, directory: pathlib.Path, body: str) -> str:
        guard = directory / "symphony-lease-guard"
        guard.write_text(body)
        guard.chmod(0o755)
        return str(guard)

    def test_missing_guard_is_typed_unknown_not_a_gate_failure(self):
        observed = MODULE.observe_lease("/nonexistent/symphony-lease-guard")
        self.assertEqual(observed["status"], "unknown")
        self.assertIn("lease-report-unavailable", observed["reason"])

    def test_valid_report_is_embedded_verbatim(self):
        with tempfile.TemporaryDirectory() as tmp:
            guard = self.write_guard(
                pathlib.Path(tmp),
                "#!/usr/bin/env bash\n"
                "cat <<'JSON'\n"
                '{"schema":"symphony-lease-guard-report/v1","ts":"2026-08-13T00:00:00Z",'
                '"tombstones":{"JOV-5029":{"state":"In Review","observedAt":1,"issueUpdatedAtEpoch":1}},'
                '"counters":{"checks":4,"suppressedStaleSnapshot":2},'
                '"orphanLaunchers":0,'
                '"capacity":{"state":"available","accounts":4,"locked":1,"cooldown":0,"available":3}}\n'
                "JSON\n",
            )
            observed = MODULE.observe_lease(guard)
        self.assertEqual(observed["status"], "ok")
        self.assertEqual(observed["tombstones"], 1)
        self.assertEqual(observed["orphanLaunchers"], 0)
        self.assertEqual(observed["counters"]["suppressedStaleSnapshot"], 2)
        self.assertEqual(observed["capacity"]["state"], "available")

    def test_failing_guard_is_typed_unknown(self):
        with tempfile.TemporaryDirectory() as tmp:
            guard = self.write_guard(
                pathlib.Path(tmp), "#!/usr/bin/env bash\nexit 1\n"
            )
            observed = MODULE.observe_lease(guard)
        self.assertEqual(observed["status"], "unknown")
        self.assertEqual(observed["reason"], "lease-report-rc-1")

    def test_malformed_report_is_typed_unknown(self):
        with tempfile.TemporaryDirectory() as tmp:
            guard = self.write_guard(
                pathlib.Path(tmp), "#!/usr/bin/env bash\necho 'not json'\n"
            )
            observed = MODULE.observe_lease(guard)
        self.assertEqual(observed["status"], "unknown")
        self.assertIn("lease-report-malformed", observed["reason"])

    def test_wrong_schema_is_typed_unknown(self):
        with tempfile.TemporaryDirectory() as tmp:
            guard = self.write_guard(
                pathlib.Path(tmp),
                "#!/usr/bin/env bash\necho '{\"schema\":\"other/v9\"}'\n",
            )
            observed = MODULE.observe_lease(guard)
        self.assertEqual(observed["status"], "unknown")
        self.assertEqual(observed["reason"], "lease-report-schema-mismatch")


class QueueStarvationBlockedSinceTests(unittest.TestCase):
    def test_starvation_clock_holds_previous_and_clears_when_not_starving(self):
        first = MODULE.queue_starvation_blocked_since(
            3, None, "2026-09-16T15:00:00Z"
        )
        self.assertEqual(first, "2026-09-16T15:00:00Z")
        held = MODULE.queue_starvation_blocked_since(
            4, "2026-09-16T15:00:00Z", "2026-09-16T16:00:00Z"
        )
        self.assertEqual(held, "2026-09-16T15:00:00Z")
        self.assertIsNone(
            MODULE.queue_starvation_blocked_since(
                0, "2026-09-16T15:00:00Z", "2026-09-16T16:00:00Z"
            )
        )

    def test_evaluate_emits_queue_blocked_since_for_clean_starvation(self):
        now = MODULE.isoformat(MODULE.utc_now())
        signals = json.loads(json.dumps(GREEN_SIGNALS))
        signals["queue"]["greenReadyPrs"] = 3
        signals["queue"]["eligiblePrs"] = 3
        receipt = MODULE.evaluate(signals, now)
        self.assertEqual(receipt["signals"]["queue"]["blockedSince"], now)
        again = json.loads(json.dumps(signals))
        again["queue"]["blockedSince"] = "2026-09-16T14:00:00Z"
        held = MODULE.evaluate(again, now)
        self.assertEqual(
            held["signals"]["queue"]["blockedSince"], "2026-09-16T14:00:00Z"
        )
        cleared = json.loads(json.dumps(GREEN_SIGNALS))
        cleared["queue"]["blockedSince"] = "2026-09-16T14:00:00Z"
        healthy = MODULE.evaluate(cleared, now)
        self.assertNotIn("blockedSince", healthy["signals"]["queue"])


class PerRepoStateIsolationTests(unittest.TestCase):
    """Default state-dir and sibling sidecars stay isolated per repository."""

    def test_default_state_dir_follows_repo_without_explicit_flag(self) -> None:
        from gem_gate_contract import fleet_sidecar_path

        with tempfile.TemporaryDirectory() as tmp:
            with mock.patch.dict(
                os.environ,
                {"GEM_WORKSPACE": tmp, "GEM_PRIORITY_GATE_REPO": "JovieInc/LogYourBody"},
            ):
                argv = ["gem-priority-gate.py", "--dry-run", "--evaluate-json", "{}"]
                with mock.patch.object(sys, "argv", argv):
                    args = MODULE.parse_args()
            jovie_state = pathlib.Path(tmp) / "state" / "gem-priority-gate"
            self.assertNotEqual(args.state_dir, jovie_state)
            self.assertEqual(args.state_dir.parent, pathlib.Path(tmp) / "state")
            # Sibling sidecars for a foreign repo never land on Jovie's files.
            self.assertNotEqual(
                fleet_sidecar_path(args.state_dir, "JovieInc/LogYourBody", "queue-snapshot.json"),
                fleet_sidecar_path(jovie_state, "JovieInc/Jovie", "queue-snapshot.json"),
            )
            with mock.patch.dict(
                os.environ,
                {"GEM_WORKSPACE": tmp, "GEM_PRIORITY_GATE_REPO": "JovieInc/Jovie"},
            ):
                argv = ["gem-priority-gate.py", "--dry-run", "--evaluate-json", "{}"]
                with mock.patch.object(sys, "argv", argv):
                    jovie_args = MODULE.parse_args()
            self.assertEqual(jovie_args.state_dir, jovie_state)


class ClosureObservationContractTests(unittest.TestCase):
    def test_unknown_observation_survives_gate_and_wire_projection(self):
        import closure_health
        from fleet_admission_receipt import project_fleet_admission_receipt

        now = MODULE.utc_now()
        for controller in ({"status": "green"}, None, {}, {"status": "unknown"}):
            with self.subTest(controller=controller), mock.patch.object(
                closure_health, "_run_graphql_snapshot",
                side_effect=ValueError("fixture observation unavailable"),
            ) as snapshot_read:
                closure = MODULE.observe_closure_health(
                    "JovieInc/Jovie", None, now,
                    controller_observation=controller,
                )
            self.assertEqual(
                snapshot_read.call_count, int(controller == {"status": "green"})
            )
            self.assertEqual(closure["status"], "red")
            self.assertFalse(closure["newIssueIntakeAllowed"])
            self.assertEqual(closure["reasons"], ["closure-observation-unknown"])
            validated = MODULE.validate_closure_health(closure)
            self.assertEqual(validated["reasons"], closure["reasons"])
            self.assertEqual(validated["repository"], "JovieInc/Jovie")

            signals = {**GREEN_SIGNALS, "closureHealth": closure}
            receipt = MODULE.evaluate(signals, MODULE.isoformat(now))
            self.assertIsNone(MODULE.live_persist_rejection_reason(receipt))
            projected = project_fleet_admission_receipt(receipt)
            for result in (receipt, projected):
                products = result["closureAdmission"]["products"]
                self.assertFalse(products["jovie"]["newIssueIntakeAllowed"])
                self.assertEqual(products["jovie"]["status"], "red")
                self.assertEqual(products["jovie"]["reasons"], closure["reasons"])
                for peer in ("logyourbody",):
                    self.assertTrue(products[peer]["newIssueIntakeAllowed"])
            self.assertTrue(receipt["remediationAdmission"]["allowed"])

            independent = {
                **GREEN_SIGNALS["closureHealth"],
                "repository": "JovieInc/LogYourBody", "productId": "logyourbody",
            }
            supplied = MODULE.evaluate(
                {**signals, "productClosureHealth": {"logyourbody": independent}},
                MODULE.isoformat(now),
            )
            self.assertTrue(
                supplied["closureAdmission"]["products"]["logyourbody"]
                ["newIssueIntakeAllowed"]
            )

    def test_malformed_evaluated_observation_never_authorizes_intake(self):
        import closure_health

        for snapshot in ({}, {"classifications": {"expiredHolds": [7]}}):
            with self.subTest(snapshot=snapshot):
                closure = closure_health.evaluate_closure_health(
                    snapshot, None, MODULE.utc_now()
                )
                self.assertEqual(closure["status"], "red")
                self.assertIn("closure-observation-unknown", closure["reasons"])
                self.assertFalse(closure["newIssueIntakeAllowed"])
                self.assertEqual(
                    MODULE.validate_closure_health(closure)["reasons"],
                    closure["reasons"],
                )

    def test_unknown_does_not_weaken_existing_admission_guards(self):
        import closure_health

        now = MODULE.utc_now()
        closure = MODULE.observe_closure_health("JovieInc/Jovie", None, now)
        contradictory = {**closure, "newIssueIntakeAllowed": True}
        self.assertEqual(
            MODULE.validate_closure_health(contradictory)["reasons"],
            [MODULE.CLOSURE_HEALTH_PLACEHOLDER_REASON],
        )
        for status in ("red", "grace"):
            for reasons in (
                ["closure-observation-unknown"],
                ["closure-observation-unknown", "expired-held-prs"],
            ):
                self.assertFalse(closure_health.issue_intake_allowed(status, reasons))
            self.assertTrue(
                closure_health.issue_intake_allowed(status, ["expired-held-prs"])
            )
        for reason in closure_health.SYSTEMS_DOWN_REASONS:
            blocked = MODULE.evaluate(
                {**GREEN_SIGNALS, "closureHealth": {**closure, "reasons": [reason]}},
                MODULE.isoformat(now),
            )
            self.assertFalse(any(
                row["newIssueIntakeAllowed"]
                for row in blocked["closureAdmission"]["products"].values()
            ))
        for reason in MODULE.SEVERE_REASONS:
            blocked = MODULE.evaluate(
                {**GREEN_SIGNALS, "closureHealth": closure,
                 "integrity": {"status": "active", "reason": reason}},
                MODULE.isoformat(now),
            )
            self.assertEqual(blocked["state"], "RED")
            self.assertFalse(any(
                blocked["workAdmission"]["productNewIssueLeaseAllowed"].values()
            ))
        no_capacity = MODULE.evaluate(
            {**GREEN_SIGNALS, "closureHealth": closure, "concurrencyEvidence": None},
            MODULE.isoformat(now),
        )
        self.assertEqual(no_capacity["concurrency"]["gem"]["maxConcurrent"], 0)
        self.assertFalse(no_capacity["concurrency"]["gem"]["evidenceAccepted"])


class PublicTrustDiagnosticsTest(unittest.TestCase):
    def test_public_diagnostics_never_read_account_credentials_or_accept_capacity(self):
        import symphony_proof_context as context
        now = MODULE.utc_now()
        runtime = {"schema": context.contract.V2_RUNTIME_IDENTITY_SCHEMA,
                   "service": context.contract.V2_OFFICIAL_RUNTIME_SERVICE,
                   "sourceRevision": "a" * 40, "binarySha256": "b" * 64,
                   "workflowSha256": "c" * 64,
                   "contractSha256": context.digest(pathlib.Path(context.contract.__file__))}
        value = {"runtime": runtime, "observedAt": MODULE.isoformat(now),
                 "accounts": [{"authPath": "/must-not-read"}], "secret": "must-not-emit"}
        with mock.patch.object(context, "private_json", return_value=value), \
                mock.patch.object(context, "validate_account_row", side_effect=AssertionError("credential read")), \
                mock.patch.object(context, "live_runtime", side_effect=AssertionError("runtime probe")):
            result = context.public_context_diagnostics(now)
            self.assertEqual(result["status"], "unknown")
            self.assertFalse(result["capacityProven"])
            self.assertFalse(result["credentialReads"])
            self.assertNotIn("must-not", json.dumps(result))
            value["runtime"] = {**runtime, "contractSha256": "0" * 64}
            self.assertEqual(context.public_context_diagnostics(now)["reason"], "imported-contract-mismatch")
            value["runtime"] = runtime
            value["observedAt"] = "2020-01-01T00:00:00Z"
            self.assertEqual(context.public_context_diagnostics(now)["reason"], "stale-enrollment")
        with mock.patch.object(context, "private_json", side_effect=ValueError("secret-value")):
            self.assertNotIn("secret-value", json.dumps(context.public_context_diagnostics(now)))

    def test_observation_diagnostics_do_not_change_rejected_admission(self):
        now = MODULE.utc_now()
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "receipt.json"
            path.write_text(json.dumps({"maxConcurrent": 99}))
            with mock.patch.object(MODULE, "validate_capacity_receipt", return_value=(False, "capacity-evidence-trust-context-unavailable", [])), \
                    mock.patch.object(MODULE, "public_context_diagnostics", return_value={"capacityProven": False}):
                result = MODULE.observe_concurrency(path, now)
        self.assertFalse(result["accepted"])
        self.assertEqual(result["acceptedEvidence"], [])
        self.assertEqual(result["reason"], "capacity-evidence-trust-context-unavailable")


class NativeUserBusEnvironmentTest(unittest.TestCase):
    def fixture(self, tmp):
        home = pathlib.Path(tmp) / "home"; home.mkdir()
        root = pathlib.Path(tmp) / "run"; root.mkdir()
        runtime = root / str(os.geteuid()); runtime.mkdir(mode=0o700)
        bus = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.addCleanup(bus.close)
        bus.bind(str(runtime / "bus"))
        return home, root, runtime

    def test_service_runner_without_login_variables_uses_its_existing_owned_bus(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(os.environ, {"HOME": "fixture"}, clear=True):
            home, root, runtime = self.fixture(tmp)
            env = MODULE.native_user_bus_environment(home, runtime_root=root)
            self.assertEqual(env["XDG_RUNTIME_DIR"], str(runtime))
            self.assertEqual(env["DBUS_SESSION_BUS_ADDRESS"], "unix:path=" + str(runtime / "bus"))
            self.assertEqual(env["HOME"], "fixture")
            self.assertNotIn("XDG_RUNTIME_DIR", os.environ, "only the observation subprocess gets context")

    def test_missing_or_non_socket_or_writable_runtime_never_manufactures_health(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(os.environ, {}, clear=True):
            home, root, runtime = self.fixture(tmp)
            (runtime / "bus").unlink()
            with self.assertRaises(OSError): MODULE.native_user_bus_environment(home, runtime_root=root)
            (runtime / "bus").write_text("not a socket")
            with self.assertRaises(ValueError): MODULE.native_user_bus_environment(home, runtime_root=root)
            (runtime / "bus").unlink(); (runtime / "bus").symlink_to(home)
            with self.assertRaises(ValueError): MODULE.native_user_bus_environment(home, runtime_root=root)
            (runtime / "bus").unlink()
            other = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM); self.addCleanup(other.close)
            other.bind(str(runtime / "bus")); runtime.chmod(0o777)
            with self.assertRaises(ValueError): MODULE.native_user_bus_environment(home, runtime_root=root)

    def test_wrong_user_or_explicit_foreign_context_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(os.environ, {}, clear=True):
            home, root, runtime = self.fixture(tmp)
            with mock.patch.object(MODULE.os, "geteuid", return_value=os.geteuid()+1):
                with self.assertRaises(ValueError): MODULE.native_user_bus_environment(home, runtime_root=root)
            for key, value in (("XDG_RUNTIME_DIR", "/run/user/99999"),
                               ("DBUS_SESSION_BUS_ADDRESS", "unix:path=/tmp/foreign-bus")):
                with self.subTest(key=key), mock.patch.dict(os.environ, {key: value}):
                    with self.assertRaises(ValueError): MODULE.native_user_bus_environment(home, runtime_root=root)

    def test_existing_exact_context_is_preserved_without_creating_any_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            home, root, runtime = self.fixture(tmp)
            env = {"XDG_RUNTIME_DIR": str(runtime), "DBUS_SESSION_BUS_ADDRESS": "unix:path="+str(runtime / "bus")}
            with mock.patch.dict(os.environ, env, clear=True):
                self.assertEqual(MODULE.native_user_bus_environment(home, runtime_root=root), env)


class NativeControllerObservationTest(unittest.TestCase):
    def setUp(self):
        bus = mock.patch.object(MODULE, "native_user_bus_environment", return_value={"fixture": "user-bus"})
        bus.start(); self.addCleanup(bus.stop)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = pathlib.Path(self.tmp.name)
        self.state = self.home / ".local/state/jovie-lanes"
        self.revision, self.tree = "a" * 40, "b" * 40
        self.objects = {"scripts/lanes": self.tree}
        self.digest = hashlib.sha256(json.dumps(self.objects, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        self.release = self.state / "releases" / self.digest / "scripts/lanes"
        self.release.mkdir(parents=True)
        (self.state / "current").symlink_to(self.release, target_is_directory=True)
        self.manifest = {"schema": "jovie-lane-release-bundle/v1", "sourceCommit": self.revision,
                         "bundleDigest": self.digest, "objects": self.objects}
        self.runner = b"# immutable native runner\n"
        (self.release / "lane_runner.py").write_bytes(self.runner)
        self.blob = hashlib.sha1(b"blob " + str(len(self.runner)).encode() + b"\0" + self.runner).hexdigest()
        self.now = MODULE.parse_time("2026-10-16T15:30:00Z")
        self.tick = {"at": "2026-10-16T15:29:50Z", "release": self.tree[:7], "error": None}
        self.service = {"Id": "jovie-lanes.service", "ActiveState": "inactive", "SubState": "dead",
                        "Result": "success", "ExecMainStatus": "0",
                        "ExecStart": ("{ path=/bin/bash ; argv[]=/bin/bash -c python3 "
                                      + str(self.state / "current/lane_runner.py") + " update; python3 "
                                      + str(self.state / "current/codex_lane.py")
                                      + " reconcile --if-due 3600; exec python3 "
                                      + str(self.state / "current/lane_runner.py")
                                      + " dispatch ; ignore_errors=no ; start_time=[fixture] ; }"),
                        "FragmentPath": str(self.home / ".config/systemd/user/jovie-lanes.service")}
        self.timer = {"Id": "jovie-lanes.timer", "ActiveState": "active", "SubState": "waiting",
                      "Result": "success", "Unit": "jovie-lanes.service",
                      "FragmentPath": str(self.home / ".config/systemd/user/jovie-lanes.timer")}
        self.identities = [self.tree, self.blob]
        self.write_receipts()

    def write_receipts(self):
        (self.release / ".release.json").write_text(json.dumps(self.manifest))
        (self.state / "tick.json").write_text(json.dumps(self.tick))

    def command(self, args, **kwargs):
        if args[0] == "git":
            self.assertEqual(args[-2:], [self.revision + ":scripts/lanes", self.revision + ":scripts/lanes/lane_runner.py"])
            output = "\n".join(self.identities) + "\n"
        elif args[:3] == ["systemctl", "--user", "show"]:
            self.assertEqual(kwargs["env"], {"fixture": "user-bus"})
            self.assertEqual(args[3:5], ["jovie-lanes.service", "jovie-lanes.timer"])
            output = "\n\n".join("\n".join(k + "=" + v for k, v in row.items()) for row in [self.service, self.timer])
        else:
            self.fail("unexpected controller observation command")
        return subprocess.CompletedProcess(args, 0, output, "")

    def observe(self):
        with mock.patch.object(MODULE.subprocess, "run", side_effect=self.command), \
                mock.patch.object(MODULE.urllib.request, "urlopen") as http:
            result = MODULE.observe_controller("http://127.0.0.1:4041/api/v1/state",
                                               now=self.now, native_state_dir=self.state)
        http.assert_not_called()
        return result

    def test_cli_defaults_to_the_canonical_native_state(self):
        with mock.patch.object(sys, "argv", ["gem-priority-gate.py"]), \
                mock.patch.object(MODULE.Path, "home", return_value=self.home):
            self.assertEqual(MODULE.parse_args().native_controller_state_dir, self.state)

    def test_native_service_tick_and_committed_release_bind_controller_health(self):
        result = self.observe()
        self.assertEqual(result["status"], "green")
        self.assertEqual(result["kind"], "native-lanes")
        self.assertEqual(result["sourceCommit"], self.revision)
        self.assertEqual(result["bundleDigest"], self.digest)
        self.assertEqual(result["tickAt"], self.tick["at"])
        self.assertNotIn("activeRuns", result)  # Worker permits are not provider payloads.
        self.service.update(ActiveState="activating", SubState="start")
        self.assertEqual(self.observe()["status"], "green")

    def test_missing_failed_or_stale_tick_never_falls_back_to_retired_http(self):
        for changes in ({"at": "2026-10-16T15:19:59Z"}, {"at": "2026-10-16T15:30:31Z"},
                        {"at": None}, {"at": "2026-10-16T15:29:50"}, {"at": "2026-10-16+15:29"}, {"release": self.revision[:7]}, {"error": "controller failed"}):
            with self.subTest(changes=changes):
                old = self.tick.copy(); self.tick.update(changes); self.write_receipts()
                self.assertEqual(self.observe()["status"], "failed")
                self.tick = old
        (self.state / "tick.json").unlink()
        self.assertEqual(self.observe()["status"], "failed")

    def beat(self, age_s):
        heartbeat = self.state / "tick-heartbeat"
        heartbeat.touch()
        os.utime(heartbeat, (self.now.timestamp() - age_s,) * 2)

    def test_long_in_flight_tick_with_a_fresh_heartbeat_stays_green(self):
        # A working tick holds tick.json's start-of-tick stamp past the receipt TTL
        # while the heartbeat proves progress (25-60 minute ticks: 2026-10-26) — the
        # same liveness evidence the stay-up watchdog consumes, never a threshold change.
        old = self.tick.copy(); self.tick.update(at="2026-10-16T15:19:50Z"); self.write_receipts()
        self.beat(60)
        result = self.observe()
        self.assertEqual(result["status"], "green")
        self.assertEqual(result["heartbeatAgeS"], 60.0)
        self.tick = old; self.write_receipts()

    def test_stale_or_irregular_heartbeat_never_certifies_a_stale_tick(self):
        old = self.tick.copy(); self.tick.update(at="2026-10-16T15:19:50Z"); self.write_receipts()
        heartbeat = self.state / "tick-heartbeat"
        heartbeat.touch()
        os.utime(heartbeat, (self.now.timestamp() - MODULE.NATIVE_HEARTBEAT_ALIVE_S - 1,) * 2)
        self.assertEqual(self.observe()["status"], "failed")
        heartbeat.unlink(); heartbeat.symlink_to(self.home / "absent-target")
        self.assertEqual(self.observe()["status"], "failed")
        self.tick = old; self.write_receipts()

    def test_a_fresh_heartbeat_never_excuses_a_failed_tick(self):
        old = self.tick.copy(); self.tick.update(error="controller failed"); self.write_receipts()
        self.beat(5)
        self.assertEqual(self.observe()["status"], "failed")
        self.tick = old; self.write_receipts()

    def test_a_fresh_heartbeat_never_excuses_a_future_dated_tick(self):
        old = self.tick.copy(); self.tick.update(at="2026-10-16T15:30:31Z"); self.write_receipts()
        self.beat(5)
        self.assertEqual(self.observe()["status"], "failed")
        self.tick = old; self.write_receipts()

    def test_failed_stopped_or_unbound_service_remains_failed(self):
        for target, changes in ((self.service, {"Result": "exit-code"}),
                                (self.service, {"ExecMainStatus": "1"}),
                                (self.service, {"ActiveState": "failed"}),
                                (self.service, {"ExecStart": "unrelated command"}),
                                (self.service, {"FragmentPath": "/tmp/unverified.service"}),
                                (self.timer, {"ActiveState": "inactive"}),
                                (self.timer, {"FragmentPath": "/tmp/unverified.timer"}),
                                (self.timer, {"Unit": "unrelated.service"}),
                                (self.service, {"SubState": "failed"}),
                                (self.service, {"ExecStart": self.service["ExecStart"].replace("path=/bin/bash", "path=/bin/echo")})):
            with self.subTest(changes=changes):
                old = target.copy(); target.update(changes)
                self.assertEqual(self.observe()["status"], "failed")
                target.clear(); target.update(old)

    def test_missing_or_unknown_service_state_cannot_count_as_healthy(self):
        for unknown in (False, True):
            with self.subTest(unknown=unknown):
                saved = self.service.copy()
                self.service.pop("ActiveState", None)
                self.service.pop("SubState", None)
                if unknown:
                    self.service["ActiveState"] = "unknown"
                self.assertEqual(self.observe()["status"], "failed")
                self.service = saved

    def test_release_manifest_and_installed_runner_must_match_git_source(self):
        self.identities = ["c" * 40, self.blob]
        self.assertEqual(self.observe()["status"], "failed")
        self.identities = [self.tree, "c" * 40]
        self.assertEqual(self.observe()["status"], "failed")
        self.identities = [self.tree, self.blob]
        self.manifest["bundleDigest"] = "0" * 64; self.write_receipts()
        self.assertEqual(self.observe()["status"], "failed")
        self.manifest["bundleDigest"] = self.digest; self.write_receipts()
        (self.release / "lane_runner.py").write_bytes(b"changed runner")
        self.assertEqual(self.observe()["status"], "failed")

    def test_release_switch_during_observation_is_unknown_not_green(self):
        command = self.command
        def switch(args, **kwargs):
            result = command(args, **kwargs)
            if args[0] == "systemctl":
                (self.state / "tick.json").write_text(json.dumps({**self.tick, "at": "2026-10-16T15:29:59Z"}))
            return result
        with mock.patch.object(MODULE.subprocess, "run", side_effect=switch):
            self.assertEqual(MODULE.observe_native_controller(self.state, self.now)["status"], "failed")

    def test_unavailable_native_evidence_never_grants_health(self):
        for failure in (subprocess.TimeoutExpired("systemctl", 5), subprocess.CalledProcessError(1, "git")):
            with self.subTest(failure=type(failure).__name__), \
                    mock.patch.object(MODULE.subprocess, "run", side_effect=failure):
                self.assertEqual(MODULE.observe_native_controller(self.state, self.now)["status"], "failed")


class WorkObservationTests(unittest.TestCase):
    def test_raw_inputs_are_bounded_regular_and_descriptor_identity_is_stable(self):
        import signal
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "evidence.json"
            self.assertIsNone(MODULE._work_input_digest(path))
            path.write_bytes(b'{"actual":true}\\n')
            self.assertEqual(MODULE._work_input_digest(path), hashlib.sha256(path.read_bytes()).hexdigest())
            path.unlink(); path.mkdir()
            with self.assertRaises((ValueError, OSError)): MODULE._work_input_digest(path)
            path.rmdir(); path.symlink_to(pathlib.Path(tmp) / "absent")
            with self.assertRaises((ValueError, OSError)): MODULE._work_input_digest(path)
            path.unlink(); os.mkfifo(path)
            def deadline(*_): raise TimeoutError("bounded-read-blocked-on-FIFO")
            previous = signal.signal(signal.SIGALRM, deadline)
            signal.setitimer(signal.ITIMER_REAL, 2)
            try:
                with self.assertRaises(ValueError): MODULE._work_input_digest(path)
            finally:
                signal.setitimer(signal.ITIMER_REAL, 0)
                signal.signal(signal.SIGALRM, previous)
            path.unlink(); path.touch()
            with path.open("wb") as handle: handle.truncate(1024 * 1024 + 1)
            with self.assertRaisesRegex(ValueError, "bounded-regular"): MODULE._work_input_digest(path)
            path.write_bytes(b"original")
            original_open = os.open
            descriptors = []
            def opened(*args, **kwargs):
                self.assertTrue(args[1] & os.O_NONBLOCK)
                self.assertTrue(args[1] & os.O_NOFOLLOW)
                fd = original_open(*args, **kwargs); descriptors.append(fd)
                return fd
            replacement = path.with_name("replacement")
            replacement.write_bytes(b"original")
            original_fdopen = os.fdopen
            @contextlib.contextmanager
            def replaced(fd, *args, **kwargs):
                with original_fdopen(fd, *args, **kwargs) as handle:
                    class Changed:
                        def read(self, limit):
                            raw = handle.read(limit)
                            replacement.replace(path)
                            return raw
                    yield Changed()
            with mock.patch.object(MODULE.os, "open", side_effect=opened), mock.patch.object(MODULE.os, "fdopen", side_effect=replaced):
                with self.assertRaisesRegex(ValueError, "changed-during-read"): MODULE._work_input_digest(path)
            for fd in descriptors:
                with self.assertRaises(OSError): os.fstat(fd)
            with mock.patch.object(MODULE.os, "open", side_effect=FileNotFoundError):
                with self.assertRaises(FileNotFoundError): MODULE._work_input_digest(path)

    @contextlib.contextmanager
    def inputs(self):
        with tempfile.TemporaryDirectory() as tmp, contextlib.ExitStack() as stack:
            state = pathlib.Path(tmp) / "gate"
            args = argparse.Namespace(repo="JovieInc/Jovie", state_dir=state,
                integrity_receipt=None, concurrency_evidence=None, independent_review_receipt=None,
                native_controller_state_dir=pathlib.Path(tmp) / "lanes", queue_target=15,
                symphony_url="http://127.0.0.1:4041/api/v1/state", production_url="https://jov.ie",
                lease_guard_bin="fixture-report", model_registry=None)
            for name, value in {"observe_main": GREEN_SIGNALS["main"],
                    "observe_concurrency": GREEN_SIGNALS["concurrencyEvidence"],
                    "observe_controller": GREEN_SIGNALS["controller"],
                    "observe_closure_health": GREEN_SIGNALS["closureHealth"],
                    "previous_closure_health": None, "observe_production": GREEN_SIGNALS["production"],
                    "observe_integrity": GREEN_SIGNALS["integrity"],
                    "observe_queue": GREEN_SIGNALS["queue"], "observe_ci_audit": {},
                    "observe_lease": {"status": "unknown"}}.items():
                stack.enter_context(mock.patch.object(MODULE, name, return_value=value))
            for name in ("write_queue_snapshot", "write_independent_review_receipt", "_write_github_cache",
                    "refresh_independent_review_receipt", "persist_live_receipt", "apply_concurrency_ratchet",
                    "write_receipt", "observe_capacity_workpad", "observe_fallback_seats", "observe_lease"):
                stack.enter_context(mock.patch.object(MODULE, name, side_effect=AssertionError("forbidden:" + name)))
            yield args

    def test_real_work_projection_never_publishes_or_probes_other_capabilities(self):
        with self.inputs() as args:
            result = MODULE.observe_work_admission(args)
            self.assertEqual(result["schema"], "jovie.fleet-work-observation/v1")
            self.assertEqual(result["mainSha"], MAIN_SHA)
            self.assertTrue(result["workAdmission"]["newImplementationAllowed"])
            self.assertFalse(result["authorizesTransition"])
            self.assertFalse(result["authorizesDispatch"])
            self.assertNotIn("concurrency", result)
            self.assertNotIn("promotionAdmission", result)
            self.assertEqual(result["gateSHA256"], hashlib.sha256(GATE.read_bytes()).hexdigest())
            MODULE.observe_queue.assert_called_once()
            self.assertIsNone(MODULE.observe_queue.call_args.kwargs["snapshot_path"])
            self.assertIsNone(MODULE.observe_controller.call_args.kwargs["snapshot_path"])
            self.assertFalse(state_has_files(args.state_dir))

    def test_observation_start_is_retained_and_replay_observes_again(self):
        from datetime import timedelta
        with self.inputs() as args:
            start = MODULE.utc_now()
            with mock.patch.object(MODULE, "utc_now", side_effect=[start, start + timedelta(seconds=7),
                    start + timedelta(seconds=20), start + timedelta(seconds=23)]):
                first = MODULE.observe_work_admission(args)
                second = MODULE.observe_work_admission(args)
            self.assertEqual(first["observedAt"], MODULE.isoformat(start))
            self.assertEqual(second["observedAt"], MODULE.isoformat(start + timedelta(seconds=20)))
            self.assertEqual(MODULE.observe_main.call_count, 2)

    def test_input_drift_or_observer_failure_never_returns_retained_pass(self):
        with self.inputs() as args:
            path = args.state_dir.parent / "integrity.json"
            path.write_text("before")
            MODULE.observe_main.side_effect = lambda repo: (path.write_text("after"), GREEN_SIGNALS["main"])[1]
            with self.assertRaisesRegex(ValueError, "work-observation-input-changed"):
                MODULE.observe_work_admission(args)
            MODULE.observe_main.side_effect = OSError("fixture unavailable")
            with self.assertRaises(OSError): MODULE.observe_work_admission(args)
            self.assertFalse(MODULE._WORK_OBSERVATION_ONLY.get())

    def test_github_observation_disables_both_cache_read_and_write(self):
        with self.inputs() as args, mock.patch.object(MODULE, "_read_github_cache", side_effect=AssertionError("cache")), \
                mock.patch.object(MODULE, "_gh_api", return_value=_gh_completed(["gh"], 'HTTP/2.0 200 OK\nETag: v1\n\n{"ok":true}')):
            MODULE.observe_main.side_effect = lambda repo: (MODULE.gh_json(repo, "fixture"), GREEN_SIGNALS["main"])[1]
            self.assertEqual(MODULE.observe_work_admission(args)["mainSha"], MAIN_SHA)

    def test_new_closure_and_integrity_holds_survive_unchanged_generation(self):
        with self.inputs() as args:
            MODULE.observe_closure_health.return_value = {**GREEN_SIGNALS["closureHealth"], "newIssueIntakeAllowed": False}
            result = MODULE.observe_work_admission(args)
            self.assertFalse(result["closureAdmission"]["newIssueIntakeAllowed"])
            MODULE.observe_integrity.return_value = {"status": "invalid"}
            self.assertFalse(MODULE.observe_work_admission(args)["workAdmission"]["newImplementationAllowed"])

    def test_unobserved_display_and_provider_fields_do_not_widen_work_policy(self):
        with self.inputs() as args:
            result = MODULE.observe_work_admission(args)
            for available in (True, False):
                signals = {**GREEN_SIGNALS,
                    "capacityWorkpad": {"schema": MODULE.CAPACITY_WORKPAD_SCHEMA, "selected": ["JOV-1"], "mainSha": MAIN_SHA},
                    "fallbackSeats": fallback_seat_signal(available, available)}
                normal = MODULE.evaluate(signals, result["observedAt"])
                for key, value in result["workAdmission"].items():
                    self.assertEqual(value, normal["workAdmission"][key])

    def test_unobserved_lease_report_has_no_work_or_closure_decision_effect(self):
        with self.inputs() as args:
            result = MODULE.observe_work_admission(args)
            MODULE.observe_lease.assert_not_called()
            for lease in ({"status": "ok", "capacity": {"available": 999}},
                          {"status": "unknown"}, {"status": "failed"}):
                normal = MODULE.evaluate({**GREEN_SIGNALS, "lease": lease,
                    "capacityWorkpad": {"schema": MODULE.CAPACITY_WORKPAD_SCHEMA, "selected": [], "mainSha": MAIN_SHA},
                    "fallbackSeats": fallback_seat_signal(False, False)}, result["observedAt"])
                self.assertEqual(result["workAdmission"], {key: normal["workAdmission"][key] for key in result["workAdmission"]})
                self.assertEqual(result["closureAdmission"]["newIssueIntakeAllowed"], normal["closureAdmission"]["newIssueIntakeAllowed"])

    def test_cli_observation_rejects_evaluate_json_or_other_modes_before_observers(self):
        for flags in (["--dry-run"], ["--evaluate-json", "{}"]):
            with self.subTest(flags=flags), mock.patch.object(sys, "argv", ["gate", "--observe-work-admission", *flags]), \
                    mock.patch.object(MODULE, "observe_signals") as observe, contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaises(SystemExit) as held: MODULE.main()
                self.assertEqual(held.exception.code, 2)
                observe.assert_not_called()

    def test_real_cli_entry_emits_only_private_work_evidence(self):
        with self.inputs() as args:
            args.observe_work_admission = True
            output = io.StringIO()
            with mock.patch.object(MODULE, "parse_args", return_value=args), contextlib.redirect_stdout(output):
                self.assertEqual(MODULE.main(), 0)
            result = json.loads(output.getvalue())
            self.assertEqual(result["schema"], "jovie.fleet-work-observation/v1")
            self.assertFalse(result["authorizesDispatch"])
            self.assertFalse(result["authorizesTransition"])
            MODULE.observe_main.assert_called_once()

    def test_unknown_main_does_not_create_an_in_memory_review_pass(self):
        with self.inputs() as args:
            verdict = MODULE.observe_work_review(args.state_dir / "absent", {"status": "unknown", "sha": MAIN_SHA}, MODULE.utc_now())
            self.assertFalse(verdict["accepted"])


def state_has_files(path):
    return path.exists() and any(path.rglob("*"))


if __name__ == "__main__":
    unittest.main()
