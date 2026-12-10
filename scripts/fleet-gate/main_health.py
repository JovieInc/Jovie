#!/usr/bin/env python3
"""What "main is green" means for the fleet gate.

Main health binds to the versioned required-check contract, the contexts the
protected branch actually requires, and the production deployment's own state
— never to the union of every context any app posts on a commit. A sibling
Vercel project's blocked deployment lands on the same SHA as a ``failure``
status and used to be indistinguishable from a red Jovie release gate
(JOVI-237). Everything here is pure: the gate passes in its GitHub readers.
"""

from __future__ import annotations

import json
import subprocess
from typing import Any, Callable

from gem_gate_contract import REQUIRED_MAIN_CHECKS

NO_VERDICT_CONCLUSIONS = frozenset({"skipped", "cancelled", "neutral"})


def real_attempts(runs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        run
        for run in runs
        if run.get("conclusion") not in {"skipped", "cancelled", "neutral"}
    ]


def latest_check_attempt(runs: list[dict[str, Any]]) -> dict[str, Any]:
    """Pick the latest real attempt of one check name.

    Merge-group / source-inactive jobs complete as ``skipped``. Those are not
    a red main — treating the newest skip as the source gate flips the fleet
    to draft-only after every land and zeroes enroll.
    """

    def sort_key(run: dict[str, Any]) -> str:
        return str(run.get("started_at") or run.get("completed_at") or "")

    pool = real_attempts(runs) or runs
    return max(pool, key=sort_key)


def select_main_release_ready(attempts: list[dict[str, Any]]) -> dict[str, Any]:
    if not attempts:
        raise ValueError("Main Release Ready check is missing")
    return latest_check_attempt(attempts)


def check_verdict(run: dict[str, Any] | None) -> str:
    """Classify one check-run attempt against the main-health contract."""
    if run is None or run.get("status") != "completed":
        return "pending"
    conclusion = run.get("conclusion")
    if conclusion == "success":
        return "success"
    if conclusion in NO_VERDICT_CONCLUSIONS:
        return "no-verdict"
    return "failed"


def classify_main_checks(
    check_runs: list[dict[str, Any]],
    required_attempts: dict[str, list[dict[str, Any]]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Split every check run on the SHA into the required/optional contract.

    JOV-4970: promotion binds only to REQUIRED_MAIN_CHECKS. Every other run is
    advisory evidence — a pending or failed optional lane stays observable in
    the receipt without flipping global main health.
    """
    by_name: dict[str, list[dict[str, Any]]] = {}
    for run in check_runs:
        name = run.get("name")
        if isinstance(name, str) and name:
            by_name.setdefault(name, []).append(run)
    required: list[dict[str, Any]] = []
    for name in sorted(REQUIRED_MAIN_CHECKS):
        attempts = required_attempts.get(name, by_name.get(name) or [])
        if not attempts:
            required.append(
                {"name": name, "classification": "required", "verdict": "missing"}
            )
            continue
        latest = latest_check_attempt(attempts)
        required.append(
            {
                "name": name,
                "classification": "required",
                "verdict": check_verdict(latest),
                "status": latest.get("status"),
                "conclusion": latest.get("conclusion"),
            }
        )
    optional: list[dict[str, Any]] = []
    for name in sorted(by_name):
        if name in REQUIRED_MAIN_CHECKS:
            continue
        latest = latest_check_attempt(by_name[name])
        optional.append(
            {
                "name": name,
                "classification": "optional",
                "verdict": check_verdict(latest),
                "status": latest.get("status"),
                "conclusion": latest.get("conclusion"),
            }
        )
    return required, optional


def observe_required_contexts(
    repo: str, read_list: Callable[[str, str], list[Any]]
) -> frozenset[str] | None:
    """The status contexts the protected branch actually requires, from live rules.

    The combined commit status on a main head is a union of every context any
    app chooses to post — sibling Vercel projects, bots and integrations that
    have nothing to do with this repository's release. A blocked sibling
    deployment therefore used to be indistinguishable from our own release
    gate going red (JOVI-237). Only the evaluated branch rules say what
    actually gates the branch. Unreadable rules return ``None`` and an empty
    required set returns an empty frozenset: the two are different facts, and
    the caller blocks on both because a repo whose rules we cannot read, or
    that requires nothing, is not a repo we know is healthy.
    """
    try:
        rules = read_list(repo, "rules/branches/main")
    except (OSError, subprocess.SubprocessError, ValueError, json.JSONDecodeError):
        return None
    contexts: set[str] = set()
    for rule in rules:
        if not isinstance(rule, dict) or rule.get("type") != "required_status_checks":
            continue
        parameters = rule.get("parameters")
        required = (
            parameters.get("required_status_checks")
            if isinstance(parameters, dict)
            else None
        )
        if not isinstance(required, list):
            return None
        for context in required:
            name = context.get("context") if isinstance(context, dict) else None
            if isinstance(name, str) and name.strip():
                contexts.add(name.strip())
    return frozenset(contexts)


def context_verdicts(
    check_runs: list[dict[str, Any]], status_states: dict[str, str]
) -> dict[str, str]:
    """Latest verdict per context name across check runs and commit statuses."""
    by_name: dict[str, list[dict[str, Any]]] = {}
    for run in check_runs:
        name = run.get("name")
        if isinstance(name, str) and name:
            by_name.setdefault(name, []).append(run)
    verdicts = {
        name: check_verdict(latest_check_attempt(runs))
        for name, runs in by_name.items()
    }
    weight = {"failed": 3, "pending": 2, "no-verdict": 1, "success": 0}
    for name, state in status_states.items():
        verdict = (
            "success"
            if state == "success"
            else "failed"
            if state in {"failure", "error"}
            else "pending"
        )
        prior = verdicts.get(name)
        if prior is None or weight[verdict] > weight[prior]:
            verdicts[name] = verdict
    return verdicts


def sibling_main_observation(
    sha: object,
    combined: dict[str, Any],
    check_runs: list[dict[str, Any]],
    required_contexts: frozenset[str] | None,
    status_states: dict[str, str],
) -> dict[str, Any]:
    """Main health for a lane whose repo has no Jovie source gate.

    Required contexts are the only evidence: only a failing context the repo
    actually requires turns main red, and a foreign context on the head (a
    sibling product's blocked deployment on a shared commit) cannot. Rules we
    cannot read, or that require nothing, are no evidence of health and hold
    main at unknown. So does a required context that posted a verdict and has
    not finished, or that never posted at all: absence is not success.
    """
    combined_state = str(combined.get("state") or "unknown")
    if not required_contexts:
        return {
            "status": "unknown",
            "sha": sha,
            "reason": "required-contexts-unreadable"
            if required_contexts is None
            else "required-contexts-empty",
            "combinedStatus": combined_state,
            "sourceGate": {
                "name": "required-status-checks",
                "status": "completed",
                "conclusion": "unknown",
            },
        }
    verdicts = context_verdicts(check_runs, status_states)
    failed = sorted(
        name for name in required_contexts if verdicts.get(name) == "failed"
    )
    pending = sorted(
        name for name in required_contexts if verdicts.get(name) == "pending"
    )
    absent = sorted(name for name in required_contexts if name not in verdicts)
    if failed:
        status, reason = "red", "required-context-failed"
    elif pending or absent:
        status, reason = "unknown", "required-context-pending"
    else:
        status, reason = "green", "required-contexts-green"
    return {
        "status": status,
        "sha": sha,
        "reason": reason,
        "combinedStatus": combined_state,
        "requiredContexts": sorted(required_contexts),
        "failedChecks": failed,
        "pendingChecks": pending + absent,
        "sourceGate": {
            "name": "required-status-checks",
            "status": "completed",
            "conclusion": "failure"
            if failed
            else "success"
            if status == "green"
            else "unknown",
        },
    }
