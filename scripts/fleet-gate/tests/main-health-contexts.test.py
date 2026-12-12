#!/usr/bin/env python3
"""JOVI-237: main health binds to what actually gates main.

The combined commit status on a main head is a union of every context any app
posts — a sibling Vercel project's blocked deployment lands there as a
``failure`` and used to be indistinguishable from Jovie's own release gate
going red. Both directions are pinned here: a foreign failure leaves the gate
green, and a failure in a required context still blocks.
"""

from __future__ import annotations

import importlib.util
import os
import pathlib
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[3]
GATE = ROOT / "scripts/fleet-gate/gem-priority-gate.py"
SPEC = importlib.util.spec_from_file_location("gem_priority_gate_contexts", GATE)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"could not load {GATE}")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)

MAIN_SHA = "a3eeefdd4dc681d1c9b5b4385720d661f5129137"


def setUpModule() -> None:
    # observe_main polls while Main Release Ready is missing or pending.
    os.environ["FLEET_GATE_RELEASE_READY_POLL_SECONDS"] = "0"


def _release_ready_success(started_at: str = "2026-10-22T14:10:00Z") -> dict[str, object]:
    return {
        "name": "Main Release Ready",
        "status": "completed",
        "conclusion": "success",
        "started_at": started_at,
        "completed_at": "2026-10-22T14:12:00Z",
    }


class MainHealthContextTests(unittest.TestCase):
    """Jovie's own path: the source gate plus the contexts main requires."""

    def test_observe_main_ignores_foreign_commit_status_failure(self):
        """JOVI-237: a sibling Vercel project's blocked deployment posts a
        ``failure`` status onto Jovie's main head. It is not one of the
        contexts main's branch rules require, so it must not turn main red —
        no Jovie check failed, and production promotion must stay open."""

        def github_response(_repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {
                    "state": "failure",
                    "statuses": [
                        {
                            "context": "Vercel – shouldimake",
                            "state": "failure",
                            "description": "Deployment was blocked",
                        },
                        {
                            "context": "Vercel – jovie-docs",
                            "state": "success",
                        },
                    ],
                }
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {"check_runs": [_release_ready_success()]}
            if endpoint.startswith("actions/artifacts?"):
                return {"artifacts": []}
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        rules = [
            {
                "type": "required_status_checks",
                "parameters": {
                    "required_status_checks": [
                        {"context": "PR Ready"},
                        {"context": "Migration Guard"},
                    ]
                },
            }
        ]
        with (
            mock.patch.object(MODULE, "gh_json", side_effect=github_response),
            mock.patch.object(MODULE, "gh_list", return_value=rules),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "green")
        self.assertEqual(observed["combinedStatus"], "failure")
        self.assertEqual(observed["foreignFailures"], ["Vercel – shouldimake"])
        self.assertEqual(observed["contract"]["requiredContexts"], ["Migration Guard", "PR Ready"])

    def test_observe_main_blocks_when_a_required_context_fails(self):
        """The other direction: a failure in a context main's branch rules
        actually require still blocks promotion."""

        def github_response(_repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {
                    "state": "failure",
                    "statuses": [
                        {"context": "Migration Guard", "state": "failure"},
                    ],
                }
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {"check_runs": [_release_ready_success()]}
            if endpoint.startswith("actions/artifacts?"):
                return {"artifacts": []}
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        rules = [
            {
                "type": "required_status_checks",
                "parameters": {
                    "required_status_checks": [{"context": "Migration Guard"}]
                },
            }
        ]
        with (
            mock.patch.object(MODULE, "gh_json", side_effect=github_response),
            mock.patch.object(MODULE, "gh_list", return_value=rules),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "red")
        self.assertEqual(observed["reason"], "required-context-failed")
        self.assertEqual(observed["failedChecks"], ["Migration Guard"])

    def test_observe_main_blocks_when_required_contexts_are_unreadable(self):
        """A repo whose branch rules we cannot read is not a repo we know is
        healthy: the failing context we cannot classify holds main at unknown,
        which blocks promotion, and never slides through as green."""

        def github_response(_repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {
                    "state": "failure",
                    "statuses": [
                        {"context": "Vercel – shouldimake", "state": "failure"}
                    ],
                }
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {"check_runs": [_release_ready_success()]}
            if endpoint.startswith("actions/artifacts?"):
                return {"artifacts": []}
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        with (
            mock.patch.object(MODULE, "gh_json", side_effect=github_response),
            mock.patch.object(MODULE, "gh_list", side_effect=OSError("rules unreadable")),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "unknown")
        self.assertEqual(observed["reason"], "required-contexts-unreadable")

    def test_observe_main_blocks_when_required_contexts_are_empty(self):
        """Readable rules that name nothing are drift, not health: main holds
        at unknown instead of grading a foreign failure as our green."""

        def github_response(_repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {
                    "state": "failure",
                    "statuses": [
                        {"context": "Vercel – shouldimake", "state": "failure"}
                    ],
                }
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {"check_runs": [_release_ready_success()]}
            if endpoint.startswith("actions/artifacts?"):
                return {"artifacts": []}
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        with (
            mock.patch.object(MODULE, "gh_json", side_effect=github_response),
            mock.patch.object(MODULE, "gh_list", return_value=[]),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "unknown")
        self.assertEqual(observed["reason"], "required-contexts-empty")

    def test_observe_main_blocks_when_a_required_context_is_mid_flight(self):
        """Absence on a final head is absence; a required context that posted
        a verdict and has not finished is mid-flight and must hold main at
        unknown rather than pass as green."""

        def github_response(_repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {"state": "pending", "statuses": []}
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {
                    "check_runs": [
                        _release_ready_success(),
                        {
                            "name": "PR Ready",
                            "status": "in_progress",
                            "conclusion": None,
                        },
                    ]
                }
            if endpoint.startswith("actions/artifacts?"):
                return {"artifacts": []}
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        rules = [
            {
                "type": "required_status_checks",
                "parameters": {
                    "required_status_checks": [{"context": "PR Ready"}]
                },
            }
        ]
        with (
            mock.patch.object(MODULE, "gh_json", side_effect=github_response),
            mock.patch.object(MODULE, "gh_list", return_value=rules),
        ):
            observed = MODULE.observe_main("JovieInc/Jovie")

        self.assertEqual(observed["status"], "unknown")
        self.assertEqual(observed["reason"], "required-context-pending")
        self.assertIn("PR Ready", observed["pendingChecks"])


class SiblingLaneMainHealthTests(unittest.TestCase):
    """Sibling lanes have no Main Release Ready job; their own required
    contexts decide, and a foreign context can never turn their main red."""

    def test_non_jovie_lane_judges_its_required_contexts_not_the_union(self):
        """JOV-5340/JOVI-237: sibling repos have no "Main Release Ready" job.
        Main health binds to the contexts their own branch rules require, and
        a foreign context on the head — another product's blocked deployment
        on a shared commit — can never turn their main red."""

        def rules(endpoint: str):
            self.assertEqual(endpoint, "rules/branches/main")
            return [
                {
                    "type": "required_status_checks",
                    "parameters": {
                        "required_status_checks": [{"context": "ci"}]
                    },
                }
            ]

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

        with (
            mock.patch.object(MODULE, "gh_json", side_effect=github_response),
            mock.patch.object(MODULE, "gh_list", side_effect=lambda _repo, endpoint: rules(endpoint)),
        ):
            observed = MODULE.observe_main("JovieInc/LogYourBody")

        self.assertEqual(observed["status"], "green")
        self.assertEqual(observed["sha"], MAIN_SHA)
        self.assertEqual(observed["sourceGate"]["name"], "required-status-checks")

        def foreign_failure_response(repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {
                    "state": "failure",
                    "statuses": [
                        {"context": "Vercel – shouldimake", "state": "failure"}
                    ],
                }
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {
                    "check_runs": [
                        {"name": "ci", "status": "completed", "conclusion": "success"}
                    ]
                }
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        with (
            mock.patch.object(MODULE, "gh_json", side_effect=foreign_failure_response),
            mock.patch.object(MODULE, "gh_list", side_effect=lambda _repo, endpoint: rules(endpoint)),
        ):
            green = MODULE.observe_main("JovieInc/LogYourBody")

        self.assertEqual(green["status"], "green")
        self.assertEqual(green["combinedStatus"], "failure")
        self.assertEqual(green["failedChecks"], [])

        def required_failure_response(repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {"state": "failure", "statuses": []}
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {
                    "check_runs": [
                        {
                            "name": "ci",
                            "status": "completed",
                            "conclusion": "failure",
                        }
                    ]
                }
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        with (
            mock.patch.object(MODULE, "gh_json", side_effect=required_failure_response),
            mock.patch.object(MODULE, "gh_list", side_effect=lambda _repo, endpoint: rules(endpoint)),
        ):
            red = MODULE.observe_main("JovieInc/LogYourBody")

        self.assertEqual(red["status"], "red")
        self.assertEqual(red["failedChecks"], ["ci"])

        def no_rules_combined_failure(repo: str, endpoint: str):
            if endpoint == "branches/main":
                return {"commit": {"sha": MAIN_SHA}}
            if endpoint == f"commits/{MAIN_SHA}/status":
                return {"state": "failure"}
            if endpoint.startswith(f"commits/{MAIN_SHA}/check-runs?"):
                return {"check_runs": []}
            raise AssertionError(f"unexpected GitHub endpoint: {endpoint}")

        with (
            mock.patch.object(MODULE, "gh_json", side_effect=no_rules_combined_failure),
            mock.patch.object(MODULE, "gh_list", return_value=[]),
        ):
            ungoverned = MODULE.observe_main("JovieInc/gbrain")

        # A repo that requires nothing, or whose rules we cannot read, is not
        # a repo we know is healthy: the combined status no longer decides.
        self.assertEqual(ungoverned["status"], "unknown")
        self.assertEqual(ungoverned["reason"], "required-contexts-empty")

        with (
            mock.patch.object(MODULE, "gh_json", side_effect=no_rules_combined_failure),
            mock.patch.object(MODULE, "gh_list", side_effect=OSError("rules unreadable")),
        ):
            unreadable = MODULE.observe_main("JovieInc/gbrain")

        self.assertEqual(unreadable["status"], "unknown")
        self.assertEqual(unreadable["reason"], "required-contexts-unreadable")


if __name__ == "__main__":
    unittest.main()
