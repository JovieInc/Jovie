#!/usr/bin/env python3
"""Versioned Gem fleet gate with separate work and promotion admission.

Invariant consumers: JOV-INV-007, JOV-INV-008, and JOV-INV-011.

Gem observes main, production, queue, controller, and explicit integrity
receipts. Symphony remains the only implementation owner, so the legacy direct
Gem ship loop is held even while the fleet work-admission gate permits approved
Linear leases.
"""

from __future__ import annotations

import argparse
import concurrent.futures
from contextvars import ContextVar
import fcntl
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any


HERMES_DIR = str(Path(__file__).resolve().parent)
_WORK_OBSERVATION_ONLY = ContextVar("fleet_work_observation_only", default=False)
if HERMES_DIR not in sys.path:
    sys.path.insert(0, HERMES_DIR)

from closure_health import (  # noqa: E402 - sibling executable module
    AUTHORITY as CLOSURE_HEALTH_AUTHORITY,
    STACK_MAX_DEPTH,
    bounded_stack_health,
    build_product_closure_health,
    empty_stack_health,
    issue_intake_allowed,
    observe_closure_health,
    project_product_admission,
)
from closure_health import SCHEMA as CLOSURE_HEALTH_SCHEMA  # noqa: E402
from summer_ci_audit import observe_ci_audit  # noqa: E402
from gem_gate_contract import (  # noqa: E402
    CAPACITY_MAX_TARGET,
    GENERATION_MARKER_PREFIX,
    MAIN_HEALTH_CONTRACT_SCHEMA,
    MAIN_HEALTH_CONTRACT_VERSION,
    REQUIRED_MAIN_CHECKS,
    V2_PROOF_SCHEMA,
    assert_repo_sidecar_path,
    fleet_sidecar_path,
    gate_state_dir,
    validate_capacity_receipt as validate_legacy_capacity_receipt,
    v2_validate_capacity_receipt,
)
from main_health import (  # noqa: E402
    NO_VERDICT_CONCLUSIONS,
    classify_main_checks,
    context_verdicts,
    observe_required_contexts,
    real_attempts,
    select_main_release_ready,
    sibling_main_observation,
)
from symphony_proof_context import load_context, public_context_diagnostics, validation_args  # noqa: E402


SCHEMA = "jovie-fleet-gate/v1"
INTEGRITY_SCHEMA = "jovie-integrity/v1"
CONCURRENCY_SCHEMA = "gem-concurrency-evidence/v1"
INDEPENDENT_REVIEW_SCHEMA = "jovie-independent-review/v1"
INDEPENDENT_REVIEW_AUTHORITY = "Gem"
INDEPENDENT_REVIEWER = "Gem"
INDEPENDENT_REVIEW_SCOPE = "exact-main-head"
QUEUE_SNAPSHOT_SCHEMA = "jovie-queue-snapshot/v2"
LANE_CAPACITY_SCHEMA = "jovie-lane-capacity/v2"
QUEUE_SNAPSHOT_TTL = timedelta(minutes=10)
CONTROLLER_SNAPSHOT_SCHEMA = "jovie-controller-snapshot/v1"
CONTROLLER_SNAPSHOT_TTL = timedelta(minutes=10)
# A working tick can hold tick.json's start-of-tick stamp past CONTROLLER_SNAPSHOT_TTL
# (dispatch ticks were measured at 25-60 minutes on 2026-10-26). Liveness for that
# in-flight window is the controller's own heartbeat: lifecycle.beat touches
# tick-heartbeat while the tick runs tracked children, the same signal the stay-up
# watchdog consumes. Past this bound the heartbeat is silence, not progress.
NATIVE_HEARTBEAT_ALIVE_S = 3 * 60  # factory_watchdog.HEARTBEAT_ALIVE_S
# Schema-padding sentinel for evaluation-failed receipts. Auto-Enroll jq
# requires a 40-hex main SHA; this value never authorizes promotion.
UNKNOWN_MAIN_SHA = "0" * 40
CLOSURE_HEALTH_PLACEHOLDER_REASON = "closure-health-receipt-missing-or-malformed"
GATE_EVALUATION_FAILED_REASON = "gate-evaluation-failed"
LIVE_PERSIST_ALLOW_ENV = "FLEET_GATE_ALLOW_LIVE_PERSIST"
LIVE_PERSIST_WRITER = "gem-priority-gate.persist_live_receipt"
UNSAFE_LIVE_PERSIST_REASONS = frozenset(
    {
        CLOSURE_HEALTH_PLACEHOLDER_REASON,
        GATE_EVALUATION_FAILED_REASON,
    }
)
# Transient trust-context loss after a mac.lan / host flap. These close
# dispatch in the live evaluation but must not pin latest.json at max0
# when a persistable approved receipt is already on disk, and they must
# remint once approved evidence is live again.
FLAP_CAPACITY_REASONS = frozenset(
    {
        "capacity-evidence-trust-context-unavailable",
        "capacity-evidence-trust-context-missing",
        "capacity-evidence-trust-context-invalid",
    }
)
# Keep in sync with the consumer fail-closed window
# (scripts/backlog-orchestrator/admitter.mjs CONTROLLER_RECEIPT_MAX_AGE_MS).
RECEIPT_STALE_AFTER = timedelta(minutes=10)
# Mirrors symphony_official_runtime.REPAIR_FEED_REASONS. Repair-feed closure
# reasons describe debt the installed controller itself retires (repairable
# open PRs, merge-progress stall, controller outage); treating them as a stop
# deadlocks controller repair against the outage it exists to fix.
REPAIR_FEED_REASONS = frozenset(
    {
        "expired-held-prs",
        "internally-repairable-prs-open",
        "no-merge-progress-over-1h",
        "queue-controller-red-over-10m",
    }
)
WRITER_LOCK_TIMEOUT_SECONDS = 60.0
SEVERE_REASONS = {
    "credential-compromise",
    "unsafe-migration-or-data-corruption",
    "broken-worktree-isolation",
    "repository-or-artifact-corruption",
    "severe-integrity-incident",
}
DEFAULT_GEM_CONCURRENCY = 4
LOCAL_REMEDIATION_CONCURRENCY_FLOOR = 1
# JOV-6462 / concurrency-ratchet-v1: after a sticky useful prove at N,
# raise the approved capacity target to N+1 toward the gate baseline,
# never past the useful-turn envelope. Remint-from-zero is recovery only.
CONCURRENCY_RATCHET_SCHEMA = "concurrency-ratchet/v1"
CONCURRENCY_RATCHET_POLICY = "concurrency-ratchet-v1"
CAPACITY_ENVELOPE = CAPACITY_MAX_TARGET
# JOV-5913: production-unbound is a deploy hold only (deploymentsAllowed stays
# False). Unbound-repair concurrency follows live Grok/Kimi OAuth seats, never
# Codex account state: an exhausted Codex pool must not serialize the fallback
# lanes (symphony-concurrency-autoscale-v1 / prod-unbound-is-deploy-hold-v1).
FALLBACK_SEAT_SCHEMA = "gem-fallback-seats/v1"
FALLBACK_SEAT_PROVIDERS = ("grok", "kimi")
# One live OAuth seat safely runs four workers on Gem (16c/62GB), matching the
# historical DEFAULT_GROK_MAX worker budget. Codex-exhausted.py no longer
# pins a provider ceiling; this budget is local to unbound-repair admission.
FALLBACK_SEAT_WORKER_BUDGET = 4
UNBOUND_REPAIR_MIN_CONCURRENCY = 1
# Same incident-only receipt ceiling as fleet_admission_receipt.py.
UNBOUND_REPAIR_MAX_CONCURRENCY = 40
DEFAULT_FALLBACK_PROBE_TIMEOUT_SECONDS = 20.0
MAX_FALLBACK_PROBE_TIMEOUT_SECONDS = 30.0
# Keep in sync with model-router.py QUOTA_RE.
FALLBACK_QUOTA_RE = re.compile(
    r"(429|402|rate.?limit|quota|usage (limit|exceeded|cap)|too many requests|"
    r"insufficient (credit|quota)|weekly usage|limit reached|can only afford|"
    r"max_tokens)",
    re.I,
)
CONTROL_PLANE_PREFIXES = (
    "canon/",
    "scripts/backlog-orchestrator/",
    "scripts/fleet-gate/",
)
# Per-repo lanes (JOV-5340): only Jovie ships through the jov.ie deploy-health
# contract and the "Main Release Ready" source gate. Sibling repos must not
# inherit Jovie's production SHA or a source check their CI does not run.
JOVIE_REPOSITORY_NAMES = frozenset({"jovieinc/jovie", "itstimwhite/jovie"})
JOVIE_PRODUCTION_HEALTH_URL = "https://jov.ie/api/health/deploy"
UTC = timezone.utc


def is_jovie_repository(repo: object) -> bool:
    return str(repo or "").casefold() in JOVIE_REPOSITORY_NAMES


def utc_now() -> datetime:
    return datetime.now(UTC)


def isoformat(value: datetime) -> str:
    return value.astimezone(UTC).isoformat().replace("+00:00", "Z")


def parse_time(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(UTC)
    except (ValueError, OverflowError):
        return None


def typed_reason(code: str, layer: str, severity: str, detail: str) -> dict[str, str]:
    return {"code": code, "layer": layer, "severity": severity, "detail": detail}


def already_admitted_cohort_semantics(promotion_mode: str) -> dict[str, Any]:
    if promotion_mode == "hold-intake":
        return {
            "preserve": True,
            "newIntakeAllowed": True,
            "semantics": "preserve-cohort-and-continue-isolated-implementation",
        }
    if promotion_mode == "blocked":
        return {
            "preserve": False,
            "newIntakeAllowed": False,
            "semantics": "dequeue-until-exact-production-recovers",
        }
    if promotion_mode == "isolated-only":
        return {
            "preserve": False,
            "newIntakeAllowed": True,
            "semantics": "isolated-only",
        }
    if promotion_mode == "controller-repair-only":
        return {
            "preserve": True,
            "newIntakeAllowed": False,
            "semantics": "preserve-cohort-and-admit-one-controller-repair",
        }
    if promotion_mode == "draft-only":
        return {
            "preserve": False,
            "newIntakeAllowed": False,
            "semantics": "draft-only",
        }
    return {
        "preserve": True,
        "newIntakeAllowed": True,
        "semantics": "normal",
    }


def read_json(path: Path) -> dict[str, Any]:
    value = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(value, dict):
        raise ValueError("receipt must be a JSON object")
    return value


def previous_closure_health(state_dir: Path) -> dict[str, Any] | None:
    """Read only the prior typed episode state; malformed history is ignored."""
    try:
        receipt = read_json(state_dir / "latest.json")
    except (OSError, ValueError, json.JSONDecodeError):
        return None
    signals = receipt.get("signals")
    if not isinstance(signals, dict):
        return None
    candidate = signals.get("closureHealth")
    if not isinstance(candidate, dict) or candidate.get("schema") != CLOSURE_HEALTH_SCHEMA:
        return None
    return candidate


def validate_closure_health(candidate: object) -> dict[str, Any]:
    """Fail new intake closed without converting closure debt into a queue hold."""
    valid = (
        isinstance(candidate, dict)
        and candidate.get("schema") == CLOSURE_HEALTH_SCHEMA
        and candidate.get("authority") == CLOSURE_HEALTH_AUTHORITY
        and candidate.get("status") in {"healthy", "grace", "red"}
        and isinstance(candidate.get("newIssueIntakeAllowed"), bool)
        and candidate.get("promotionContinues") is True
        and candidate.get("remediationContinues") is True
        and isinstance(candidate.get("reasons"), list)
        and all(isinstance(reason, str) for reason in candidate.get("reasons", []))
        and candidate.get("newIssueIntakeAllowed")
        is issue_intake_allowed(candidate.get("status"), candidate.get("reasons"))
    )
    if valid:
        result = dict(candidate)
        stack_health = bounded_stack_health(result.get("stackHealth"))
        repair_actions = result.get("repairActions")
        result["stackHealth"] = stack_health
        result["repairActions"] = (
            repair_actions
            if isinstance(repair_actions, list)
            else stack_health["repairActions"]
        )
        product_id = result.get("productId")
        if isinstance(product_id, str) and product_id:
            result["productId"] = product_id
        return result
    return {
        "schema": CLOSURE_HEALTH_SCHEMA,
        "status": "red",
        "authority": CLOSURE_HEALTH_AUTHORITY,
        "newIssueIntakeAllowed": False,
        "promotionContinues": True,
        "remediationContinues": True,
        "blockedActivities": [
            "new-issue-lease",
            "new-implementation",
            "fallback-pr-generation",
        ],
        "reasons": [CLOSURE_HEALTH_PLACEHOLDER_REASON],
        "stackHealth": empty_stack_health(),
        "repairActions": [],
    }


_GITHUB_ETAG_RE = re.compile(r'^(?:W/)?"[0-9A-Fa-f]+"$')


def _github_http_cache_dir() -> Path | None:
    """Persistent conditional-GET cache. ``off`` disables it."""
    raw = os.environ.get("FLEET_GATE_HTTP_CACHE")
    if raw == "off":
        return None
    if raw:
        return Path(raw)
    workspace = os.environ.get("GEM_WORKSPACE", "/home/timwhite/gem-workspace")
    return Path(workspace) / "state" / "gem-priority-gate" / "github-http-cache"


def _github_cache_path(repo: str, endpoint: str) -> Path | None:
    directory = _github_http_cache_dir()
    if directory is None:
        return None
    digest = hashlib.sha256(f"{repo}\n{endpoint}".encode()).hexdigest()
    return directory / digest


def _read_github_cache(path: Path) -> tuple[str | None, dict[str, Any] | None]:
    try:
        etag = path.with_name(path.name + ".etag").read_text(encoding="utf-8").strip()
        body = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None, None
    if not _GITHUB_ETAG_RE.fullmatch(etag) or not isinstance(body, dict):
        return None, None
    return etag, body


def _write_github_cache(path: Path, etag: str, body: str) -> None:
    if not _GITHUB_ETAG_RE.fullmatch(etag):
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(body, encoding="utf-8")
    temporary.replace(path)
    etag_path = path.with_name(path.name + ".etag")
    etag_temporary = etag_path.with_name(etag_path.name + ".tmp")
    etag_temporary.write_text(etag + "\n", encoding="utf-8")
    etag_temporary.replace(etag_path)


def _parse_gh_include(stdout: str) -> tuple[int | None, dict[str, str], str]:
    if not stdout.startswith("HTTP/"):
        return None, {}, stdout
    separator = "\r\n\r\n" if "\r\n\r\n" in stdout else "\n\n"
    head, _, body = stdout.partition(separator)
    lines = head.splitlines()
    try:
        status = int(lines[0].split()[1])
    except (IndexError, ValueError):
        return None, {}, stdout
    headers: dict[str, str] = {}
    for line in lines[1:]:
        key, sep, value = line.partition(":")
        if sep:
            headers[key.strip().lower()] = value.strip()
    return status, headers, body


def _gh_api(endpoint: str, etag: str | None) -> subprocess.CompletedProcess[str]:
    command = ["gh", "api", "--include"]
    if etag:
        command.extend(["-H", f"If-None-Match: {etag}"])
    command.append(endpoint)
    return subprocess.run(
        command,
        check=False,
        capture_output=True,
        text=True,
        timeout=20,
    )


# Fast 5xx and network failures get three attempts (sleep 1s, then 2s).
# A client timeout already waited the gh timeout, so it gets one extra
# attempt only. The fleet-promotion job is five minutes (JOV-8338: wave
# 39794210914 failed closed on the first blip).
GH_TRANSIENT_OBSERVATION_ATTEMPTS = 3


def gh_json(repo: str, endpoint: str) -> dict[str, Any]:
    """Read one GitHub REST object, revalidating with If-None-Match.

    A 304 does not count against the primary rate limit. The cached body is
    the last 200 for that exact endpoint. A rejected or missing validator
    refetches unconditionally.

    Transient 5xx and network failures retry with bounded backoff before the
    error is raised. A completed body is not retried: a missing or red Main
    Release Ready check still fails closed in ``observe_main``, and a 4xx
    fails on the first attempt.
    """
    return _gh_json_retrying(repo, endpoint, revalidate=True)


def gh_list(repo: str, endpoint: str) -> list[Any]:
    """Read one GitHub REST array. Evaluated branch rules are a list, not an object."""
    result = _gh_api(f"repos/{repo}/{endpoint}", None)
    if result.returncode != 0:
        raise subprocess.CalledProcessError(
            result.returncode, result.args, result.stdout, result.stderr
        )
    status, _headers, body = _parse_gh_include(result.stdout)
    value = json.loads(body if status is not None else result.stdout)
    if not isinstance(value, list):
        raise ValueError("GitHub response was not an array")
    return value


def _retry_transient_read(error: BaseException, attempt: int) -> bool:
    if attempt + 1 >= GH_TRANSIENT_OBSERVATION_ATTEMPTS:
        return False
    if not transient_gh_observation_error(error):
        return False
    if isinstance(error, subprocess.TimeoutExpired) and attempt >= 1:
        return False
    return True


def _gh_json_retrying(repo: str, endpoint: str, *, revalidate: bool) -> dict[str, Any]:
    last_error: BaseException | None = None
    for attempt in range(GH_TRANSIENT_OBSERVATION_ATTEMPTS):
        try:
            return _gh_json(repo, endpoint, revalidate=revalidate)
        except (OSError, subprocess.SubprocessError) as error:
            last_error = error
            if not _retry_transient_read(error, attempt):
                raise
            time.sleep(attempt + 1)
    assert last_error is not None
    raise last_error


def _gh_json(repo: str, endpoint: str, *, revalidate: bool) -> dict[str, Any]:
    cache = None if _WORK_OBSERVATION_ONLY.get() else _github_cache_path(repo, endpoint)
    etag, cached = _read_github_cache(cache) if revalidate and cache is not None else (None, None)
    result = _gh_api(f"repos/{repo}/{endpoint}", etag)
    if result.returncode != 0 and "unknown flag" in result.stderr and "--include" in result.args:
        fallback = subprocess.run(
            ["gh", "api", f"repos/{repo}/{endpoint}"],
            check=True,
            capture_output=True,
            text=True,
            timeout=20,
        )
        value = json.loads(fallback.stdout)
        if not isinstance(value, dict):
            raise ValueError("GitHub response was not an object")
        return value
    status, headers, body = _parse_gh_include(result.stdout)
    if status == 304:
        if cached is not None:
            return cached
        if revalidate:
            return _gh_json(repo, endpoint, revalidate=False)
        raise subprocess.CalledProcessError(
            result.returncode or 1, result.args, result.stdout, result.stderr
        )
    if result.returncode != 0 or (status is not None and not 200 <= status < 300):
        raise subprocess.CalledProcessError(
            result.returncode or 1, result.args, result.stdout, result.stderr
        )
    payload = body if status is not None else result.stdout
    value = json.loads(payload)
    if not isinstance(value, dict):
        raise ValueError("GitHub response was not an object")
    if cache is not None and status is not None:
        try:
            _write_github_cache(cache, headers.get("etag", ""), payload)
        except OSError:
            pass
    return value


def observe_generation_marker(repo: str, sha: object) -> dict[str, Any]:
    """Read the exact production-generation-verified-<sha> artifact marker.

    The Production Controller preserves this artifact after its final marker
    decision for the exact generation. An artifact bound to an older SHA never
    matches the name filter; an expired artifact is stale evidence, not proof.
    """
    name = f"{GENERATION_MARKER_PREFIX}{sha}"
    try:
        listing = gh_json(repo, f"actions/artifacts?per_page=100&name={name}")
    except (OSError, subprocess.SubprocessError, ValueError, json.JSONDecodeError) as error:
        return {
            "name": name,
            "verified": False,
            "stale": False,
            "error": f"generation-marker-observation-failed: {error}",
        }
    artifacts = [
        artifact
        for artifact in listing.get("artifacts") or []
        if isinstance(artifact, dict) and artifact.get("name") == name
    ]
    live = [artifact for artifact in artifacts if artifact.get("expired") is False]
    result: dict[str, Any] = {
        "name": name,
        "verified": bool(live),
        "stale": bool(artifacts) and not live,
    }
    if live:
        result["artifactId"] = live[0].get("id")
    return result


# fleet-promotion timeout is 5 minutes (production-controller.yml). Closure
# observation may use 120s and the queue snapshot may use ~40s, so this poll
# stays inside the remainder (60 + 120 + 40 < 300).
MAIN_RELEASE_READY_POLL_BUDGET_SECONDS = 60
MAIN_RELEASE_READY_POLL_INTERVAL_SECONDS = 5
CHECK_RUN_PAGE_SIZE = 100
CHECK_RUN_MAX_PAGES = 20


def _release_ready_poll_budget() -> float:
    raw = os.environ.get("FLEET_GATE_RELEASE_READY_POLL_SECONDS")
    if raw is None or not raw.strip():
        return float(MAIN_RELEASE_READY_POLL_BUDGET_SECONDS)
    try:
        return max(0.0, float(raw))
    except ValueError:
        return float(MAIN_RELEASE_READY_POLL_BUDGET_SECONDS)


def list_named_check_runs(repo: str, sha: object, name: str) -> list[dict[str, Any]]:
    """Read every attempt of one check name, including attempts past page 1.

    JOV-8338 wave 39794210914: merge-group Main Release Ready for d15d0c50
    sat on check-run page 3. An unfiltered first page can be short while
    later pages still hold the named check, and the old 1k cap can drop it.
    ``check_name`` plus ``filter=all`` keeps reading while a page is full
    or ``total_count`` still points at a later page. A short first page
    therefore cannot hide the named check.
    """
    encoded = urllib.parse.quote(name, safe="")
    collected: list[dict[str, Any]] = []
    for page in range(1, CHECK_RUN_MAX_PAGES + 1):
        checks = gh_json(
            repo,
            f"commits/{sha}/check-runs?check_name={encoded}&filter=all&per_page={CHECK_RUN_PAGE_SIZE}&page={page}",
        )
        page_runs = checks.get("check_runs")
        if not isinstance(page_runs, list):
            raise ValueError(f"{name} check-run page was not a list")
        collected.extend(
            run for run in page_runs if isinstance(run, dict) and run.get("name") == name
        )
        total = checks.get("total_count")
        more = (
            isinstance(total, int)
            and not isinstance(total, bool)
            and page * CHECK_RUN_PAGE_SIZE < total
        )
        if len(page_runs) < CHECK_RUN_PAGE_SIZE and not more:
            break
    return collected


def _awaiting_exact_head_release_ready(observed: dict[str, Any]) -> bool:
    """True when push CI has not created the check yet, or it is still pending.

    A completed green or red verdict is terminal. Transport failures are not
    this wait: gh_json already retried those.
    """
    if observed.get("status") in {"green", "red"}:
        return False
    reason = observed.get("reason")
    if reason in {
        "required-check-pending",
        "required-check-missing",
        "required-check-no-verdict",
    }:
        return True
    error = str(observed.get("error") or "")
    if "Main Release Ready check is missing" in error:
        return True
    if "no completed real attempt" in error:
        return True
    return False


def observe_main_release_ready_jobs(repo: str, sha: object) -> list[dict[str, Any]]:
    """Read Main Release Ready from the exact-SHA CI push run.

    JOV-INV-023: check-run flood must not freeze a bound-green factory.

    Commit check-runs on this repo are flooded by controller/agent suites, so
    the named source gate can be missing from the first 1k check-runs while
    the CI workflow job itself succeeded. That observation gap must not freeze
    a bound-green factory.
    """
    runs = gh_json(repo, f"actions/runs?head_sha={sha}&event=push&per_page=30")
    attempts: list[dict[str, Any]] = []
    for run in runs.get("workflow_runs") or []:
        path = str(run.get("path") or "").split("@", 1)[0]
        if path != ".github/workflows/ci.yml":
            continue
        if run.get("head_sha") != sha:
            continue
        run_id = run.get("id")
        if not run_id:
            continue
        jobs = gh_json(repo, f"actions/runs/{run_id}/jobs?per_page=100")
        for job in jobs.get("jobs") or []:
            if job.get("name") != "Main Release Ready":
                continue
            attempts.append(
                {
                    "name": job.get("name"),
                    "status": job.get("status"),
                    "conclusion": job.get("conclusion"),
                    "started_at": job.get("started_at"),
                    "completed_at": job.get("completed_at"),
                    "html_url": job.get("html_url"),
                    "source": "ci-workflow-job",
                }
            )
    return attempts


MAIN_RELEASE_READY_FALLBACK_MAX_AGE_MS = 3 * 60 * 60 * 1000


def observe_recent_real_release_ready(repo: str, now: datetime) -> dict[str, Any] | None:
    """Find the most recent real Main Release Ready attempt on main history.

    JOV-8000 follow-up 27: a queue merge lands the tip through the merge-group
    CI, whose Main Release Ready job is skipped by design (its `if:` binds to
    event=push). The direct push CI run starts minutes later; until its Main
    Release Ready completes, the exact tip carries only skipped attempts and
    observe_main reads main-unknown — a window after EVERY queue merge. This
    fallback reads the recent push CI runs on main (newest first) and returns
    the newest real (success/failed — not skipped/cancelled/neutral) Main
    Release Ready attempt within a freshness bound, or None when none exists
    (the caller fails closed as before). An ancestor's green gate within the
    bound is honest main evidence: the direct push CI on the tip re-proves it
    in minutes, and a real failure on the newest attempt wins regardless of
    age ordering.
    """
    try:
        runs = gh_json(repo, "actions/workflows/ci.yml/runs?branch=main&event=push&per_page=10")
    except (OSError, subprocess.SubprocessError, ValueError, json.JSONDecodeError):
        return None
    now_ms = now.timestamp() * 1000
    for run in runs.get("workflow_runs") or []:
        run_sha = run.get("head_sha")
        run_created = run.get("created_at")
        if not run_sha or not run_created:
            continue
        created = parse_time(run_created)
        if created is None:
            continue
        if now_ms - created.timestamp() * 1000 > MAIN_RELEASE_READY_FALLBACK_MAX_AGE_MS:
            break
        run_id = run.get("id")
        if not run_id:
            continue
        try:
            jobs = gh_json(repo, f"actions/runs/{run_id}/jobs?per_page=100")
        except (OSError, subprocess.SubprocessError, ValueError, json.JSONDecodeError):
            continue
        for job in jobs.get("jobs") or []:
            if job.get("name") != "Main Release Ready":
                continue
            conclusion = job.get("conclusion")
            if conclusion in {"skipped", "cancelled", "neutral"}:
                continue
            if job.get("status") != "completed":
                continue
            return {
                "name": "Main Release Ready",
                "status": job.get("status"),
                "conclusion": conclusion,
                "startedAt": job.get("started_at"),
                "completedAt": job.get("completed_at"),
                "htmlUrl": job.get("html_url"),
                "source": "ancestor-ci-workflow-job",
                "ancestorSha": run_sha,
                "ancestorRunCreatedAt": run_created,
            }
    return None


def observe_main(repo: str) -> dict[str, Any]:
    """Observe main, polling while the exact-head release check is not created or pending.

    The wait is bounded by ``MAIN_RELEASE_READY_POLL_BUDGET_SECONDS`` so it
    fits in the fleet-promotion job. A completed red check returns immediately.
    A check that is still absent when the budget expires fails closed.
    """
    budget = _release_ready_poll_budget()
    deadline = time.monotonic() + budget
    while True:
        observed = _observe_main_once(repo)
        if not _awaiting_exact_head_release_ready(observed):
            return observed
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return observed
        time.sleep(min(MAIN_RELEASE_READY_POLL_INTERVAL_SECONDS, remaining))


def _observe_main_once(repo: str) -> dict[str, Any]:
    sha: object = UNKNOWN_MAIN_SHA
    try:
        branch = gh_json(repo, "branches/main")
        sha = branch.get("commit", {}).get("sha")
        if not sha:
            raise ValueError("main SHA missing")
        combined = gh_json(repo, f"commits/{sha}/status")
        # The combined status is a union of every context any app posts on the
        # head (sibling Vercel projects, bots, integrations). It stays
        # diagnostic evidence: main health binds to the branch's required
        # contexts and the production deployment, never to that union
        # (JOVI-237: a sibling's blocked deploy froze every Jovie promotion).
        status_states = {
            str(row.get("context")).strip(): str(row.get("state") or "").lower()
            for row in (combined.get("statuses") or [])
            if isinstance(row, dict) and str(row.get("context") or "").strip()
        }
        required_contexts: frozenset[str] | None = None
        check_runs: list[dict[str, Any]] = []
        for page in range(1, 11):
            checks = gh_json(repo, f"commits/{sha}/check-runs?per_page=100&page={page}")
            page_runs = checks.get("check_runs", [])
            if not isinstance(page_runs, list):
                page_runs = []
            check_runs.extend(page_runs)
            if len(page_runs) < 100:
                break
        # Name-filtered pagination. The unfiltered scan above is optional-check
        # evidence and stops on a short page; Main Release Ready on a later
        # page (d15d0c50 page 3) still has to be found.
        release_attempts = list_named_check_runs(repo, sha, "Main Release Ready")
        if not real_attempts(release_attempts):
            if is_jovie_repository(repo):
                release_attempts.extend(observe_main_release_ready_jobs(repo, sha))
            elif not release_attempts:
                # Sibling lanes do not run Jovie's "Main Release Ready" job.
                # Judge them by the contexts their own branch protection
                # requires, never by the union of everything posted on the
                # head; a repo that publishes no required context keeps the
                # combined status as the only signal it has.
                return sibling_main_observation(
                    sha,
                    combined,
                    check_runs,
                    observe_required_contexts(repo, gh_list),
                    status_states,
                )
        # JOV-4970: main health binds to the versioned required-check contract
        # and the exact generation marker, not to every check run on the SHA.
        # Optional lanes (Generate Screenshots, agent suites) stay observable
        # in pendingChecks/failedChecks without classifying main.
        # A new main head can precede both its push CI and the skipped
        # merge-group check. Keep that missing verdict in the normal unresolved
        # path so the same bounded recent-CI fallback can evaluate it.
        latest = select_main_release_ready(release_attempts) if release_attempts else {}
        marker = observe_generation_marker(repo, sha)
        required_checks, optional_checks = classify_main_checks(
            check_runs,
            {"Main Release Ready": release_attempts},
        )
        failed = [entry["name"] for entry in required_checks if entry["verdict"] == "failed"]
        # Required branch-protection contexts are the rest of what gates main.
        # A context that never posts on a main push (PR Ready and friends are
        # source-PR contexts) is absent, not failed: absence is no verdict.
        # Every other failing context — a sibling project's blocked deploy, a
        # bot, an integration — is foreign evidence and never flips main.
        # The rules read is lazy: it is only needed to classify a failure the
        # source gate did not already decide.
        verdicts = context_verdicts(check_runs, status_states)
        other_failed = sorted(
            name
            for name, verdict in verdicts.items()
            if verdict == "failed" and name not in REQUIRED_MAIN_CHECKS
        )
        other_pending = sorted(
            name
            for name, verdict in verdicts.items()
            if verdict == "pending" and name not in REQUIRED_MAIN_CHECKS
        )
        # The source gate's required contexts are source-PR contexts: they
        # never post on a push head, so absence there is absence. A context
        # that did post and has not finished is mid-flight, not absent, and
        # holds main at unknown. Rules we cannot read, or that name nothing,
        # are no evidence of health either.
        context_blocker = ""
        required_pending: list[str] = []
        foreign_failures: list[str] = []
        required_failed: list[str] = []
        if other_failed or other_pending:
            required_contexts = observe_required_contexts(repo, gh_list)
            if not required_contexts:
                context_blocker = (
                    "required-contexts-unreadable"
                    if required_contexts is None
                    else "required-contexts-empty"
                )
            else:
                required_failed = [
                    name for name in other_failed if name in required_contexts
                ]
                required_pending = [
                    name for name in other_pending if name in required_contexts
                ]
                foreign_failures = [
                    name for name in other_failed if name not in required_contexts
                ]
                if required_failed:
                    failed = failed + required_failed
                elif required_pending:
                    context_blocker = "required-context-pending"
        unresolved = [
            entry["name"]
            for entry in required_checks
            if entry["verdict"] in {"missing", "pending", "no-verdict"}
        ]
        combined_state = str(combined.get("state") or "unknown")
        conclusion = latest.get("conclusion")
        if failed:
            status = "red"
            reason = "required-check-failed" if not required_failed else "required-context-failed"
        elif context_blocker:
            status = "unknown"
            reason = context_blocker
        elif unresolved:
            status = "unknown"
            reason = (
                "required-check-missing"
                if any(entry["verdict"] == "missing" for entry in required_checks)
                else "required-check-pending"
                if any(entry["verdict"] == "pending" for entry in required_checks)
                else "required-check-no-verdict"
            )
        else:
            status = "green"
            reason = (
                "required-checks-green-generation-verified"
                if marker.get("verified") is True
                else "required-checks-green-generation-unverified"
            )
        observed = {
            "status": status,
            "sha": sha,
            "reason": reason,
            "combinedStatus": combined_state,
            "sourceGate": {
                "name": "Main Release Ready",
                "status": latest.get("status"),
                "conclusion": conclusion,
                "startedAt": latest.get("started_at"),
                "completedAt": latest.get("completed_at"),
            },
            "contract": {
                "schema": MAIN_HEALTH_CONTRACT_SCHEMA,
                "version": MAIN_HEALTH_CONTRACT_VERSION,
                "requiredChecks": sorted(REQUIRED_MAIN_CHECKS),
                "requiredContexts": sorted(required_contexts or ()),
            },
            "foreignFailures": foreign_failures,
            "requiredChecks": required_checks,
            "optionalChecks": optional_checks,
            "checks": required_checks + optional_checks,
            "pendingChecks": sorted(
                {
                    entry["name"]
                    for entry in required_checks + optional_checks
                    if entry["verdict"] == "pending"
                }
                | set(required_pending)
            ),
            "failedChecks": sorted(
                {
                    entry["name"]
                    for entry in required_checks + optional_checks
                    if entry["verdict"] == "failed"
                }
                | set(required_failed)
            ),
            "generationVerified": marker.get("verified") is True,
            "marker": marker,
        }
        # The ancestor fallback covers the source gate's queue-merge window
        # only. A required-context blocker is current head evidence: a green
        # ancestor must not clear it.
        if status == "unknown" and not context_blocker and (
            conclusion in NO_VERDICT_CONCLUSIONS
            or any(entry["verdict"] in {"missing", "pending", "no-verdict"} for entry in required_checks)
        ):
            # JOV-8000 follow-up 27+28: the queue-merge window — the tip's
            # Main Release Ready attempts are the merge-group run's skipped-
            # by-design one and/or the just-started direct push CI's PENDING
            # one (the follow-up-27 fix only covered the skipped shape; the
            # 38019846033 run bound through the pending window minutes after
            # it landed). Fall back to the most recent REAL attempt within
            # the freshness bound (an ancestor's push-CI gate); green main
            # via the ancestor also lets the independent-review refresh
            # write a fresh exact-head receipt (clearing head-mismatch in
            # the same window). Fail closed when no real attempt exists
            # within the bound.
            observed["error"] = (
                f"Main Release Ready has no completed real attempt for {sha} "
                f"(latest conclusion: {conclusion}; unresolved: "
                f"{', '.join(sorted({entry['verdict'] for entry in required_checks if entry['verdict'] in {'missing', 'pending', 'no-verdict'}}))})"
            )
            fallback = observe_recent_real_release_ready(repo, utc_now())
            if fallback is not None and fallback.get("conclusion") == "success":
                observed["status"] = "green"
                observed["reason"] = "required-checks-green-ancestor-fallback"
                observed["sourceGate"] = fallback
                observed["error"] = (
                    f"exact-head gate pending (latest conclusion: {conclusion}); "
                    f"fell back to the newest real Main Release Ready attempt "
                    f"within {MAIN_RELEASE_READY_FALLBACK_MAX_AGE_MS // 60000}m "
                    f"(ancestor {fallback.get('ancestorSha')})"
                )
            elif fallback is not None and fallback.get("conclusion") in {"failure", "error", "timed_out", "startup_failure"}:
                observed["status"] = "red"
                observed["reason"] = "required-check-failed-ancestor"
                observed["sourceGate"] = fallback
        elif status == "unknown" and any(
            entry["verdict"] == "missing" for entry in required_checks
        ):
            missing = [entry["name"] for entry in required_checks if entry["verdict"] == "missing"]
            observed["error"] = (
                f"Required main check is missing for {sha}: "
                f"{', '.join(missing)}"
            )
        return observed

    except (OSError, subprocess.SubprocessError, ValueError, json.JSONDecodeError) as error:
        # Transport failures reach here only after gh_json's bounded
        # 5xx/network backoff. A missing or pending Main Release Ready check
        # is polled by observe_main. A red conclusion never raises.
        observed_sha = sha if valid_commit_sha(sha, exact=True) else UNKNOWN_MAIN_SHA
        return {
            "status": "unknown",
            "sha": observed_sha,
            "error": f"github-observation-failed: {error}",
        }


def native_user_bus_environment(home: Path, *, runtime_root: Path = Path("/run/user")) -> dict[str, str]:
    """Supply the existing same-user bus when a service runner lacks login context."""
    env = dict(os.environ)
    uid = os.geteuid()
    runtime = runtime_root / str(uid)
    canonical = {"XDG_RUNTIME_DIR": str(runtime),
                 "DBUS_SESSION_BUS_ADDRESS": "unix:path=" + str(runtime / "bus")}
    # Never redirect an explicitly different context or cross a user boundary.
    if any(env.get(key) and env[key] != value for key, value in canonical.items()):
        raise ValueError("native controller user bus identity mismatch")
    if all(env.get(key) == value for key, value in canonical.items()):
        return env
    if home.stat().st_uid != uid:
        raise ValueError("native controller user identity mismatch")
    directory, socket = runtime.lstat(), (runtime / "bus").lstat()
    if (not stat.S_ISDIR(directory.st_mode) or directory.st_uid != uid
            or directory.st_mode & 0o022
            or not stat.S_ISSOCK(socket.st_mode) or socket.st_uid != uid):
        raise ValueError("native controller user bus unavailable")
    return {**env, **canonical}


def native_heartbeat_age(state_dir: Path, now: datetime) -> float | None:
    """Age (seconds) of the controller's tick-heartbeat, or None when absent/irregular.

    The heartbeat is regular-file liveness evidence written by the same tracked
    lifecycle helper the tick receipt comes from; a symlink or special file is
    not evidence.
    """
    try:
        info = (state_dir / "tick-heartbeat").lstat()
    except OSError:
        return None
    if not stat.S_ISREG(info.st_mode):
        return None
    return now.timestamp() - info.st_mtime


def observe_native_controller(state_dir: Path, now: datetime) -> dict[str, Any]:
    """Observe the installed lanes runtime; a retired HTTP endpoint is not authority."""
    failed = {"status": "failed", "kind": "native-lanes", "source": "native-runtime",
              "observedAt": isoformat(now)}
    try:
        state = state_dir.resolve(strict=True)
        home = state.parents[2]
        if state != home / ".local/state/jovie-lanes" or not (state / "current").is_symlink():
            raise ValueError("native state identity unavailable")
        release = (state / "current").resolve(strict=True)
        parts = release.relative_to(state / "releases").parts
        if len(parts) != 3 or parts[1:] != ("scripts", "lanes") or not re.fullmatch(r"[0-9a-f]{64}", parts[0]):
            raise ValueError("installed release identity unavailable")
        manifest_path, tick_path = release / ".release.json", state / "tick.json"
        if manifest_path.is_symlink() or tick_path.is_symlink():
            raise ValueError("native evidence is not a regular receipt")
        manifest_bytes, tick_bytes = manifest_path.read_bytes(), tick_path.read_bytes()
        manifest, tick = json.loads(manifest_bytes), json.loads(tick_bytes)
        objects = manifest.get("objects")
        revision = manifest.get("sourceCommit")
        if (manifest.get("schema") != "jovie-lane-release-bundle/v1"
                or not valid_commit_sha(revision, exact=True) or not isinstance(objects, dict)
                or manifest.get("bundleDigest") != parts[0]
                or hashlib.sha256(json.dumps(objects, sort_keys=True, separators=(",", ":")).encode()).hexdigest() != parts[0]):
            raise ValueError("installed release manifest mismatch")
        runner = release / "lane_runner.py"
        if runner.is_symlink():
            raise ValueError("installed runner identity unavailable")
        runner_bytes = runner.read_bytes()
        git = subprocess.run(
            ["git", "--no-optional-locks", "-c", "core.hooksPath=" + os.devnull,
             "-C", str(home / "devin-sweep/Jovie"), "rev-parse",
             revision + ":scripts/lanes", revision + ":scripts/lanes/lane_runner.py"],
            capture_output=True, text=True, check=True, timeout=5,
            env={**{key: value for key, value in os.environ.items() if not key.startswith("GIT_")},
                 "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull,
                 "GIT_CONFIG_SYSTEM": os.devnull, "GIT_NO_REPLACE_OBJECTS": "1",
                 "GIT_NO_LAZY_FETCH": "1", "GIT_OPTIONAL_LOCKS": "0"})
        identities = git.stdout.splitlines()
        runner_blob = hashlib.sha1(b"blob " + str(len(runner_bytes)).encode() + b"\0" + runner_bytes).hexdigest()
        if identities != [objects.get("scripts/lanes"), runner_blob]:
            raise ValueError("installed runner does not match its source revision")
        tick_at = tick.get("at")
        observed = (datetime.fromisoformat(tick_at.replace("Z", "+00:00"))
                    if isinstance(tick_at, str) else None)
        tick_revision = tick.get("release")
        tick_age = (now - observed) if observed is not None else None
        # A tick stamp older than CONTROLLER_SNAPSHOT_TTL is not by itself a dead
        # controller: a working dispatch holds tick.json's start-of-tick stamp past
        # that bound (ticks ran 25-60 minutes on 2026-10-26), exactly while the
        # service keeps spawning workers. For that in-flight window the tick's own
        # heartbeat is the liveness evidence — lifecycle.beat touches
        # tick-heartbeat while the tick runs tracked children. A missing,
        # irregular or stale heartbeat still fails closed, as does a failed tick,
        # an unbound release identity or a future-dated stamp: the heartbeat
        # never manufactures health, it only certifies an in-flight tick.
        heartbeat_age = native_heartbeat_age(state, now)
        receipt_fresh = (tick_age is not None
                         and -timedelta(seconds=30) <= tick_age <= CONTROLLER_SNAPSHOT_TTL)
        heartbeat_fresh = (tick_age is not None and tick_age >= -timedelta(seconds=30)
                           and heartbeat_age is not None
                           and heartbeat_age <= NATIVE_HEARTBEAT_ALIVE_S)
        if (observed is None or observed.tzinfo is None or observed.utcoffset() is None
                or not (receipt_fresh or heartbeat_fresh)
                or not isinstance(tick_revision, str) or not re.fullmatch(r"[0-9a-f]{7,40}", tick_revision)
                or not str(objects.get("scripts/lanes", "")).startswith(tick_revision) or "error" not in tick or tick["error"] is not None):
            raise ValueError("native controller tick is stale, failed or unbound")
        unit_read = subprocess.run(
            ["systemctl", "--user", "show", "jovie-lanes.service", "jovie-lanes.timer",
             "--property=Id,ActiveState,SubState,Result,ExecMainStatus,ExecStart,FragmentPath,Unit"],
            capture_output=True, text=True, check=True, timeout=5,
            env=native_user_bus_environment(home))
        units = {}
        for block in unit_read.stdout.strip().split("\n\n"):
            fields = dict(line.split("=", 1) for line in block.splitlines() if "=" in line)
            units[fields.get("Id")] = fields
        service, timer = units.get("jovie-lanes.service", {}), units.get("jovie-lanes.timer", {})
        runner_command = "python3 " + str(state / "current/lane_runner.py")
        expected_script = (runner_command + " update; python3 "
                           + str(state / "current/codex_lane.py") + " reconcile --if-due 3600; exec "
                           + runner_command + " dispatch")
        expected_exec = "{ path=/bin/bash ; argv[]=/bin/bash -c " + expected_script + " ; ignore_errors=no ;"
        service_states = {"active": "running", "activating": "start", "inactive": "dead"}
        if (service.get("Result") != "success" or service.get("ExecMainStatus") != "0"
                or service.get("ActiveState") not in service_states
                or service_states[service["ActiveState"]] != service.get("SubState")
                or service.get("FragmentPath") != str(home / ".config/systemd/user/jovie-lanes.service")
                or not service.get("ExecStart", "").startswith(expected_exec)
                or timer.get("ActiveState") != "active" or timer.get("Result") != "success"
                or timer.get("SubState") not in {"waiting", "running"}
                or timer.get("FragmentPath") != str(home / ".config/systemd/user/jovie-lanes.timer")
                or timer.get("Unit") != "jovie-lanes.service"):
            raise ValueError("native controller service identity or health unavailable")
        if ((state / "current").resolve(strict=True) != release
                or manifest_path.read_bytes() != manifest_bytes or tick_path.read_bytes() != tick_bytes
                or runner.read_bytes() != runner_bytes):
            raise ValueError("native controller evidence changed during observation")
        return {"status": "green", "kind": "native-lanes", "source": "native-runtime",
                "observedAt": isoformat(now), "tickAt": tick["at"],
                "sourceCommit": revision, "bundleDigest": parts[0],
                "heartbeatAgeS": round(heartbeat_age, 1) if heartbeat_age is not None else None,
                "service": "jovie-lanes.service", "timer": "jovie-lanes.timer"}
    except (OSError, ValueError, TypeError, IndexError, AttributeError, subprocess.SubprocessError):
        return {**failed, "error": "native-controller-evidence-unavailable"}


def observe_controller(
    url: str,
    snapshot_path: Path | None = None,
    now: datetime | None = None,
    native_state_dir: Path | None = None,
) -> dict[str, Any]:
    """Observe Symphony :4041. Connection blips must not flip hold-intake to blocked.

    Live #16187 was CLEAN/PR-Ready, then autoenroll ran with promotionMode=blocked
    because urlopen hit connection refused during a symphony-ui-pilot restart.
    Reuse a fresh last-known green snapshot for the same transient class as
    queue observation (connection refused / timeout).
    """
    observed_at = now or utc_now()
    if native_state_dir is not None:
        return observe_native_controller(native_state_dir, observed_at)
    try:
        with urllib.request.urlopen(url, timeout=5) as response:  # noqa: S310 - fixed local URL by default
            value = json.loads(response.read().decode("utf-8"))
        if not isinstance(value, dict):
            raise ValueError("controller state was not an object")
        observed = {
            "status": "green",
            "kind": "symphony",
            "url": url,
            "activeRuns": len(value.get("running", [])),
            "source": "live",
            "observedAt": isoformat(observed_at),
        }
        if snapshot_path is not None:
            write_queue_snapshot(
                snapshot_path,
                {"schema": CONTROLLER_SNAPSHOT_SCHEMA, **observed},
            )
        return observed
    except (OSError, ValueError, json.JSONDecodeError, urllib.error.URLError) as error:
        if snapshot_path is not None and transient_gh_observation_error(error):
            cached = load_last_known_controller(snapshot_path, observed_at)
            if cached is not None:
                return {
                    **cached,
                    "error": f"controller-observation-failed-used-last-known: {error}",
                }
        if is_retired_controller_endpoint(url, error):
            # JOV-8000 follow-up 24: the default symphony state URL is the
            # RETIRED Elixir endpoint (:4041, decommissioned per #20931).
            # Connection refused against it is the permanent retired-endpoint
            # class, not a controller crash — the parked capacity shape the
            # hold-intake semantics already define ("A parked controller (…
            # :4041 connection refused) is that same capacity shape, not a
            # crash"). Named so the receipt distinguishes retired from failed:
            # crashed (failed) holds runtime intake; parked does not — already
            # green PRs continue promoting in hold-intake, and the reason stays
            # in the controller-failure family so hold-intake's bounded set
            # still engages. Fail-closed is preserved: parked is not green.
            return {
                "status": "parked",
                "kind": "symphony",
                "url": url,
                "retired": True,
                "error": f"controller-endpoint-retired: {error}",
                "observedAt": isoformat(observed_at),
            }
        return {
            "status": "failed",
            "kind": "symphony",
            "url": url,
            "error": f"controller-observation-failed: {error}",
        }


def is_retired_controller_endpoint(url: object, error: BaseException) -> bool:
    """Whether an observation failure is the retired-endpoint class.

    The retired default symphony URL is the decommissioned Elixir state API
    (http://127.0.0.1:4041/api/v1/state, #20931). A connection-level refusal
    against it is permanent by construction: the service is retired, so no
    observation can ever go green and no last-known snapshot can exist.
    """
    return isinstance(url, str) and url.rstrip("/") == (
        "http://127.0.0.1:4041/api/v1/state"
    ) and (
        isinstance(error, (ConnectionRefusedError, ConnectionResetError))
        or (
            isinstance(error, urllib.error.URLError)
            and isinstance(getattr(error, "reason", None), OSError)
        )
        or "connection refused" in str(error).lower()
    )


def load_last_known_controller(path: Path, now: datetime) -> dict[str, Any] | None:
    if not path.exists():
        return None
    try:
        data = read_json(path)
    except (OSError, ValueError, json.JSONDecodeError):
        return None
    if data.get("schema") != CONTROLLER_SNAPSHOT_SCHEMA or data.get("status") != "green":
        return None
    observed_at = parse_time(data.get("observedAt"))
    if observed_at is None or now - observed_at > CONTROLLER_SNAPSHOT_TTL:
        return None
    return {
        "status": "green",
        "kind": "symphony",
        "url": data.get("url"),
        "activeRuns": data.get("activeRuns"),
        "source": "last-known",
        "observedAt": data.get("observedAt"),
    }


def observe_build_info(build_info_url: str) -> dict[str, Any]:
    """Read the public production identity receipt for deployed-SHA binding."""
    try:
        with urllib.request.urlopen(build_info_url, timeout=5) as response:  # noqa: S310 - derived from the configured health URL
            if response.status < 200 or response.status >= 300:
                return {"deployedSha": None, "buildInfoHttpStatus": response.status}
            final_url = response.geturl()
            if final_url.rstrip("/") != build_info_url.rstrip("/"):
                return {
                    "deployedSha": None,
                    "buildInfoError": "build-info redirected away from the configured alias",
                }
            value = json.loads(response.read().decode("utf-8"))
        if not isinstance(value, dict):
            raise ValueError("build-info was not an object")
        commit_sha = value.get("commitSha")
        return {
            "deployedSha": commit_sha
            if isinstance(commit_sha, str) and commit_sha
            else None
        }
    except urllib.error.HTTPError as error:
        return {"deployedSha": None, "buildInfoHttpStatus": error.code}
    except (OSError, ValueError, json.JSONDecodeError, urllib.error.URLError) as error:
        return {
            "deployedSha": None,
            "buildInfoError": f"build-info-observation-failed: {error}",
        }


def observe_lease(guard_bin: str) -> dict[str, Any]:
    """JOV-5031: additive, observation-only lease health signal.

    Runs the lease guard's report (tombstones, redispatch-suppression
    counters, orphan-launcher count, typed account capacity) and embeds it
    verbatim. Missing guard, timeouts, and malformed reports degrade to a
    typed unknown and never gate the fleet receipt.
    """
    try:
        result = subprocess.run(
            [guard_bin, "report"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
            timeout=10,
        )
    except (OSError, subprocess.SubprocessError) as error:
        return {"status": "unknown", "reason": f"lease-report-unavailable: {error}"}
    if result.returncode != 0:
        return {"status": "unknown", "reason": f"lease-report-rc-{result.returncode}"}
    try:
        value = json.loads(result.stdout.decode("utf-8"))
    except (ValueError, UnicodeDecodeError) as error:
        return {"status": "unknown", "reason": f"lease-report-malformed: {error}"}
    if not isinstance(value, dict) or value.get("schema") != "symphony-lease-guard-report/v1":
        return {"status": "unknown", "reason": "lease-report-schema-mismatch"}
    return {
        "status": "ok",
        "observedAt": value.get("ts"),
        "tombstones": len(value.get("tombstones") or {}),
        "counters": value.get("counters") or {},
        "orphanLaunchers": value.get("orphanLaunchers"),
        "capacity": value.get("capacity") or {"state": "unknown", "reason": "missing"},
    }


DATABASE_PROBE_ATTEMPTS = 3


def observe_database(production_url: str) -> dict[str, str]:
    """Observe public DB liveness on the configured production origin only.

    Deploy liveness deliberately omits private dependency diagnostics. Never
    infer database readiness from that aggregate response or carry diagnostics
    into a fleet receipt. Uncertain DB evidence remains unknown.

    A transport blip (connection error, timeout, or an edge error page) is
    not a database verdict, so transport-class failures get the same bounded
    three-attempt retry as the other live observers. Authoritative verdicts
    (a parseable liveness document in any state, a redirect, an unexpected
    status) return immediately and are never retried. Pass conditions,
    freshness bounds, and the unknown-blocks-visibly rule are unchanged.
    """
    def unknown(reason: str) -> dict[str, str]:
        return {"status": "unknown", "detail": f"database health probe: {reason}"}

    try:
        origin = urllib.parse.urlsplit(production_url)
        if (origin.scheme != "https" or not origin.hostname
                or origin.username is not None or origin.password is not None
                or origin.query or origin.fragment):
            return unknown("untrusted production origin")
        # Validate the port before constructing the credential-free same-origin URL.
        origin.port
        url = urllib.parse.urlunsplit((origin.scheme, origin.netloc, "/api/health/db", "", ""))
    except (OSError, ValueError, OverflowError):
        return unknown("untrusted production origin")

    last_transport_reason = ""
    for attempt in range(DATABASE_PROBE_ATTEMPTS):
        try:
            try:
                with urllib.request.urlopen(url, timeout=5) as response:  # noqa: S310 - configured origin
                    status, final_url = response.status, response.geturl()
                    body = response.read().decode("utf-8")
            except urllib.error.HTTPError as error:
                status, final_url = error.code, error.geturl()
                body = error.read().decode("utf-8", "replace")
            try:
                value = json.loads(body)
            except ValueError:
                # An HTML edge/error page is a transport-class blip, not a
                # liveness verdict; retry it like any other blip.
                last_transport_reason = f"attempt {attempt + 1}: edge returned a non-JSON body"
                if attempt + 1 < DATABASE_PROBE_ATTEMPTS:
                    time.sleep(attempt + 1)
                continue
        except (OSError, urllib.error.URLError) as error:
            last_transport_reason = f"attempt {attempt + 1}: {error}"
            if attempt + 1 < DATABASE_PROBE_ATTEMPTS:
                time.sleep(attempt + 1)
            continue
        try:
            if final_url != url:
                return unknown("redirected away from the configured database endpoint")
            if not isinstance(value, dict) or not isinstance(value.get("healthy"), bool):
                return unknown("malformed public liveness schema")
            timestamp = value.get("timestamp")
            if not isinstance(timestamp, str):
                return unknown("missing observation timestamp")
            observed_at = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
            if observed_at.tzinfo is None:
                return unknown("timestamp has no timezone")
            age = utc_now() - observed_at.astimezone(UTC)
            if not timedelta(0) <= age <= timedelta(minutes=10):
                return unknown("stale or future-dated observation")
            if value["healthy"] is False and status in (200, 503):
                return {"status": "red", "detail": "same-origin database health check failed"}
            if value["healthy"] is True and status == 200:
                return {"status": "green", "detail": "same-origin database health check passed"}
            return unknown("unexpected HTTP status or contradictory liveness")
        except ValueError:
            # A parseable response with unparseable evidence is authoritative
            # brokenness, not a transport blip: return it, never retry it.
            return unknown("transport or malformed response")
    return unknown(
        f"transport or malformed response after {DATABASE_PROBE_ATTEMPTS} "
        f"attempts: {last_transport_reason or 'no response'}"
    )


def observe_production(url: str) -> dict[str, Any]:
    def dependencies(final_url: str, value: object) -> dict[str, Any]:
        alias_ok = (
            isinstance(value, dict)
            and final_url.rstrip("/") == url.rstrip("/")
        )
        return {
            "vercel-alias": {
                "status": "green" if alias_ok else "red",
                "detail": "canonical alias resolved without redirect"
                if alias_ok
                else f"canonical alias redirected to {final_url}",
            },
            "database": observe_database(url),
        }

    try:
        with urllib.request.urlopen(url, timeout=5) as response:  # noqa: S310 - configured health URL
            if response.status < 200 or response.status >= 300:
                return {"status": "red", "url": url, "httpStatus": response.status}
            final_url = response.geturl()
            if final_url.rstrip("/") != url.rstrip("/"):
                return {
                    "status": "red",
                    "url": url,
                    "finalUrl": final_url,
                    "detail": "production health redirected away from the configured alias",
                }
            value = json.loads(response.read().decode("utf-8"))
        if not isinstance(value, dict):
            raise ValueError("production health was not an object")
        reported_status = value.get("status")
        # Anonymous deploy liveness is {healthy: true|false} with no status.
        # Keep accepting the legacy {status: healthy|ok} body until every
        # production deploy has the new handler.
        if reported_status is None and isinstance(value.get("healthy"), bool):
            reported_status = "healthy" if value.get("healthy") else "unhealthy"
        observed: dict[str, Any] = {
            "status": "green" if reported_status in ("healthy", "ok") else "red",
            "url": url,
            "reportedStatus": reported_status,
            "dependencies": dependencies(final_url, value),
        }
    except urllib.error.HTTPError as error:
        try:
            value = json.loads(error.read().decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            value = None
        return {
            "status": "red",
            "url": url,
            "httpStatus": error.code,
            "error": "production-observation-http-error",
            "dependencies": dependencies(error.geturl(), value),
        }
    except (OSError, ValueError, json.JSONDecodeError, urllib.error.URLError) as error:
        return {
            "status": "unknown",
            "url": url,
            "error": f"production-observation-failed: {error}",
        }
    if observed["status"] == "green":
        # A healthy payload alone is not deployment authority: bind the green
        # signal to the immutable deployed SHA advertised by build-info so a
        # stale production deploy can never pass as current-main proof.
        observed.update(observe_build_info(url.rsplit("/", 1)[0] + "/build-info"))
    return observed


def repository_bound_production(main: dict[str, Any]) -> dict[str, Any]:
    """Production signal for lanes without a separate deployed service.

    Sibling repos (LYB/Symphony/gbrain) have no jov.ie deploy to observe.
    Their production identity is the repository main head itself, so the
    deployed SHA binds to the observed main SHA and never to Jovie's.
    """
    sha = main.get("sha")
    bound = valid_commit_sha(sha, exact=True)
    return {
        "status": "green" if bound else "unknown",
        "deployedSha": sha if bound else None,
        "source": "repository-main-no-production-lane",
    }


def deployment_bound(main_sha: object, deployed_sha: object) -> bool:
    """True only when production is provably running the exact main SHA."""
    return (
        valid_commit_sha(main_sha, exact=True)
        and valid_commit_sha(deployed_sha, exact=True)
        and main_sha == deployed_sha
    )


def valid_commit_sha(value: object, *, exact: bool = False) -> bool:
    """Validate a full or GitHub-style abbreviated lowercase commit SHA."""
    return (
        isinstance(value, str)
        and (len(value) == 40 if exact else 7 <= len(value) <= 40)
        and all(character in "0123456789abcdef" for character in value)
    )


def observe_integrity(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {"status": "clear", "source": "no-active-receipt"}
    try:
        receipt = read_json(path)
    except (OSError, ValueError, json.JSONDecodeError) as error:
        return {
            "status": "invalid",
            "reason": "invalid-integrity-receipt",
            "detail": str(error),
            "source": str(path),
        }
    status = receipt.get("status")
    reason = receipt.get("reason")
    if receipt.get("schema") != INTEGRITY_SCHEMA or status not in {
        "clear",
        "active",
        "resolved",
    }:
        return {
            "status": "invalid",
            "reason": "invalid-integrity-receipt",
            "detail": "receipt schema or status is invalid",
            "source": str(path),
        }
    if status == "active" and reason not in SEVERE_REASONS:
        return {
            "status": "invalid",
            "reason": "invalid-integrity-receipt",
            "detail": "active receipt does not name an allowed severe incident",
            "source": str(path),
        }
    return {
        "status": status,
        "reason": reason,
        "detail": receipt.get("detail"),
        "source": str(path),
    }


def validate_capacity_receipt(value: object, now: datetime):
    """Revalidate v2 against operator-owned files, never receipt assertions.

    The envelope schema was retained by the additive v2 producer. Runtime
    binding or any v2 row selects the v2 boundary even when malformed; legacy
    receipts retain their existing validator during the composed rollout.
    """
    rows = value.get("acceptedEvidence") if isinstance(value, dict) else None
    v2 = isinstance(value, dict) and (
        "runtime" in value or "contractSha256" in value
        or (isinstance(rows, list) and any(
            isinstance(row, dict) and row.get("schema") == V2_PROOF_SCHEMA for row in rows
        ))
    )
    if not v2:
        return validate_legacy_capacity_receipt(value, now)
    try:
        context = load_context(now)
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
        return False, "capacity-evidence-trust-context-unavailable", []
    return v2_validate_capacity_receipt(value, now, **validation_args(context))


def observe_concurrency(path: Path, now: datetime) -> dict[str, Any]:
    """Accept only fresh, cross-checked useful-turn proof rows."""
    if not path.exists():
        return {
            "schema": CONCURRENCY_SCHEMA,
            "accepted": False,
            "reason": "capacity-evidence-missing",
        }
    try:
        receipt = read_json(path)
    except (OSError, ValueError, json.JSONDecodeError):
        return {
            "schema": CONCURRENCY_SCHEMA,
            "accepted": False,
            "reason": "capacity-evidence-malformed",
        }
    if not isinstance(receipt, dict):
        return {
            "schema": CONCURRENCY_SCHEMA,
            "accepted": False,
            "reason": "capacity-evidence-malformed",
        }
    accepted, reason, proofs = validate_capacity_receipt(receipt, now)
    observation = {**receipt, "accepted": accepted, "reason": reason, "acceptedEvidence": proofs}
    if not accepted and reason == "capacity-evidence-trust-context-unavailable":
        observation["trustDiagnostics"] = public_context_diagnostics(now)
    return observation


def _fallback_probe_timeout() -> float:
    try:
        value = float(
            os.environ.get(
                "GEM_FALLBACK_PROBE_TIMEOUT_SECONDS",
                DEFAULT_FALLBACK_PROBE_TIMEOUT_SECONDS,
            )
        )
    except (TypeError, ValueError):
        return DEFAULT_FALLBACK_PROBE_TIMEOUT_SECONDS
    if value <= 0:
        return DEFAULT_FALLBACK_PROBE_TIMEOUT_SECONDS
    return min(value, MAX_FALLBACK_PROBE_TIMEOUT_SECONDS)


def _fallback_registry_path(configured: Path | None) -> Path | None:
    env_value = os.environ.get("GEM_MODEL_REGISTRY")
    explicit = configured or (Path(env_value).expanduser() if env_value else None)
    if explicit is not None:
        return explicit if explicit.is_file() else None
    script_dir = Path(__file__).resolve().parent
    candidates = [
        script_dir / "config" / "model-registry.json",
        script_dir / "model-registry.json",
        # Installed Symphony fallback bundle on the Gem host.
        Path.home()
        / ".local/bin/.symphony-codex-auth-fallback/current/model-registry.json",
    ]
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    return None


def _resolve_seat_executable(model: dict[str, Any]) -> str | None:
    candidates: list[str] = []
    env_key = model.get("executable_env")
    if isinstance(env_key, str) and env_key:
        explicit = os.environ.get(env_key)
        if explicit:
            candidates.append(explicit)
    if model.get("provider") == "grok":
        alias = os.environ.get("GEM_GROK_BIN")
        if alias:
            candidates.append(alias)
        home = Path.home()
        candidates.extend([str(home / ".local/bin/grok"), str(home / ".grok/bin/grok")])
    default = model.get("executable_default")
    if isinstance(default, str) and default:
        candidates.append(default)
    for candidate in candidates:
        expanded = Path(candidate).expanduser()
        resolved = (
            str(expanded) if expanded.is_absolute() else shutil.which(candidate)
        )
        if resolved and os.access(resolved, os.X_OK):
            return resolved
    return None


def _probe_fallback_seat(model: dict[str, Any], timeout: float) -> tuple[bool, str]:
    """Prove one fallback OAuth seat with the registry's own probe definition."""
    executable = _resolve_seat_executable(model)
    if executable is None:
        return False, "executable-missing"
    argv_template = model.get("probe_argv")
    if (
        not isinstance(argv_template, list)
        or not argv_template
        or not all(isinstance(part, str) for part in argv_template)
    ):
        return False, "probe-undefined"
    argv = [
        part.format(executable=executable, model=model["model"])
        for part in argv_template
    ]
    try:
        result = subprocess.run(
            argv,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
            timeout=timeout,
        )
    except (OSError, subprocess.SubprocessError, ValueError):
        return False, "probe-failed"
    raw = (result.stdout or b"") + b"\n" + (result.stderr or b"")
    output = raw.decode(errors="replace")
    lowered = output.lower()
    forbidden = [
        pattern.lower()
        for pattern in (model.get("probe_forbidden_patterns") or [])
        if isinstance(pattern, str) and pattern
    ]
    if any(pattern in lowered for pattern in forbidden):
        return False, "auth-or-runtime-failed"
    if FALLBACK_QUOTA_RE.search(output):
        return False, "pool-quota-exhausted"
    if model.get("probe_mode") == "json-model-key":
        try:
            payload = json.loads(result.stdout.decode(errors="replace"))
        except (ValueError, UnicodeDecodeError):
            return False, "probe-invalid-json"
        models = payload.get("models") if isinstance(payload, dict) else None
        if result.returncode != 0 or not isinstance(models, dict) or model["model"] not in models:
            return False, "model-unlisted"
        return True, "ready"
    if result.returncode != 0:
        return False, "probe-failed"
    if model.get("provider") == "grok" and model["model"] not in output:
        return False, "model-unlisted"
    return True, "ready"


def _unavailable_fallback_seats(reason: str) -> dict[str, Any]:
    return {
        "schema": FALLBACK_SEAT_SCHEMA,
        "availableSeats": 0,
        "providers": {},
        "reason": reason,
    }


def observe_fallback_seats(
    now: datetime, registry_path: Path | None = None
) -> dict[str, Any]:
    """Count live Grok/Kimi OAuth seats from the model registry probes.

    Observation only: a missing registry, an unresolvable executable, or a
    failed probe degrades the seat to unavailable and the receipt falls back
    to the fail-closed floor. Codex account state is never consulted, so a
    Codex outage cannot shrink fallback repair capacity.
    """
    path = _fallback_registry_path(registry_path)
    if path is None:
        return _unavailable_fallback_seats("model-registry-missing")
    try:
        registry = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError, json.JSONDecodeError):
        return _unavailable_fallback_seats("model-registry-malformed")
    models = registry.get("models") if isinstance(registry, dict) else None
    if not isinstance(models, list):
        return _unavailable_fallback_seats("model-registry-malformed")
    selected: dict[str, dict[str, Any]] = {}
    for model in models:
        provider = model.get("provider") if isinstance(model, dict) else None
        if (
            provider in FALLBACK_SEAT_PROVIDERS
            and provider not in selected
            and isinstance(model.get("model"), str)
        ):
            selected[provider] = model
    missing = [name for name in FALLBACK_SEAT_PROVIDERS if name not in selected]
    if missing:
        return _unavailable_fallback_seats(
            f"fallback-providers-missing:{','.join(missing)}"
        )
    timeout = _fallback_probe_timeout()
    providers: dict[str, dict[str, Any]] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(selected)) as pool:
        futures = {
            pool.submit(_probe_fallback_seat, model, timeout): name
            for name, model in selected.items()
        }
        for future in concurrent.futures.as_completed(futures):
            name = futures[future]
            try:
                available, reason = future.result()
            except Exception:
                available, reason = False, "probe-error"
            providers[name] = {"available": available, "reason": reason}
    return {
        "schema": FALLBACK_SEAT_SCHEMA,
        "observedAt": isoformat(now),
        "providers": providers,
        "availableSeats": sum(
            1 for entry in providers.values() if entry["available"]
        ),
    }


def normalize_fallback_seats(value: object) -> dict[str, Any]:
    """Fail-closed normalization of the fallback seat signal."""
    if not isinstance(value, dict) or value.get("schema") != FALLBACK_SEAT_SCHEMA:
        return _unavailable_fallback_seats("fallback-seat-evidence-unavailable")
    providers = value.get("providers")
    if not isinstance(providers, dict):
        return _unavailable_fallback_seats("fallback-seat-evidence-malformed")
    normalized: dict[str, dict[str, Any]] = {}
    for name in FALLBACK_SEAT_PROVIDERS:
        entry = providers.get(name)
        if not isinstance(entry, dict) or not isinstance(entry.get("available"), bool):
            return _unavailable_fallback_seats("fallback-seat-evidence-malformed")
        normalized[name] = {
            "available": entry["available"],
            "reason": str(entry.get("reason") or "unknown"),
        }
    result: dict[str, Any] = {
        "schema": FALLBACK_SEAT_SCHEMA,
        "providers": normalized,
        "availableSeats": sum(
            1 for entry in normalized.values() if entry["available"]
        ),
    }
    observed_at = value.get("observedAt")
    if isinstance(observed_at, str) and observed_at:
        result["observedAt"] = observed_at
    return result


def unbound_repair_concurrency(seats: dict[str, Any]) -> int:
    """Seat-derived unbound-repair concurrency.

    Missing or malformed seat evidence fails closed to the floor. Host
    pressure is enforced separately at the worker launch layer, so this
    admission never re-introduces a Codex-exhaustion cap on Grok/Kimi.
    """
    available = seats.get("availableSeats")
    if not isinstance(available, int) or isinstance(available, bool) or available < 0:
        return UNBOUND_REPAIR_MIN_CONCURRENCY
    derived = available * FALLBACK_SEAT_WORKER_BUDGET
    return max(
        UNBOUND_REPAIR_MIN_CONCURRENCY,
        min(UNBOUND_REPAIR_MAX_CONCURRENCY, derived),
    )


def unbound_repair_slots(seats: dict[str, Any], gem_concurrency: int) -> int:
    """Prefer live Grok/Kimi OAuth seats; else useful-turn scale; else 1."""
    if seats.get("schema") == FALLBACK_SEAT_SCHEMA and seats.get("reason") is None:
        return unbound_repair_concurrency(seats)
    if (
        isinstance(gem_concurrency, int)
        and not isinstance(gem_concurrency, bool)
        and gem_concurrency >= 1
    ):
        return min(gem_concurrency, UNBOUND_REPAIR_MAX_CONCURRENCY)
    return UNBOUND_REPAIR_MIN_CONCURRENCY


def validate_independent_review(
    receipt: object, expected_head_sha: object, now: datetime
) -> dict[str, Any]:
    """Accept only a typed, fresh review of the exact current main head."""
    if receipt is None:
        return {
            "schema": INDEPENDENT_REVIEW_SCHEMA,
            "status": "missing",
            "authority": None,
            "reviewer": None,
            "reviewId": None,
            "headSha": None,
            "scope": INDEPENDENT_REVIEW_SCOPE,
            "observedAt": None,
            "accepted": False,
            "reason": "independent-review-receipt-missing",
        }
    if not isinstance(receipt, dict):
        return {
            "schema": INDEPENDENT_REVIEW_SCHEMA,
            "status": None,
            "authority": None,
            "reviewer": None,
            "reviewId": None,
            "headSha": None,
            "scope": None,
            "observedAt": None,
            "accepted": False,
            "reason": "independent-review-receipt-malformed",
        }
    fields = {
        "schema": receipt.get("schema"),
        "status": receipt.get("status"),
        "authority": receipt.get("authority"),
        "reviewer": receipt.get("reviewer"),
        "reviewId": receipt.get("reviewId"),
        "headSha": receipt.get("headSha"),
        "scope": receipt.get("scope"),
        "observedAt": receipt.get("observedAt"),
    }
    required_shape = (
        fields["schema"] == INDEPENDENT_REVIEW_SCHEMA
        and fields["status"] == "passed"
        and fields["authority"] == INDEPENDENT_REVIEW_AUTHORITY
        and fields["reviewer"] == INDEPENDENT_REVIEWER
        and isinstance(fields["reviewId"], str)
        and bool(fields["reviewId"])
        and fields["scope"] == INDEPENDENT_REVIEW_SCOPE
        and valid_commit_sha(fields["headSha"], exact=True)
        and valid_commit_sha(expected_head_sha, exact=True)
    )
    if not required_shape:
        return {
            **fields,
            "accepted": False,
            "reason": "independent-review-receipt-malformed",
        }
    if fields["headSha"] != expected_head_sha:
        return {
            **fields,
            "accepted": False,
            "reason": "independent-review-head-mismatch",
        }
    observed_at = parse_time(fields["observedAt"])
    if observed_at is None:
        return {
            **fields,
            "accepted": False,
            "reason": "independent-review-receipt-malformed",
        }
    age = now - observed_at
    if age < timedelta(0):
        return {
            **fields,
            "accepted": False,
            "reason": "independent-review-receipt-future",
        }
    if age > RECEIPT_STALE_AFTER:
        return {
            **fields,
            "accepted": False,
            "reason": "independent-review-receipt-stale",
        }
    return {
        **fields,
        "observedAt": isoformat(observed_at),
        "accepted": True,
        "reason": "fresh-exact-head-independent-review",
    }


def build_independent_review_receipt(main: dict[str, Any], now: datetime) -> dict[str, Any]:
    """Gem review of the exact main head after Main Release Ready succeeded."""
    sha = main.get("sha")
    gate = main.get("sourceGate") or {}
    completed = gate.get("completedAt") or isoformat(now)
    return {
        "schema": INDEPENDENT_REVIEW_SCHEMA,
        "status": "passed",
        "authority": INDEPENDENT_REVIEW_AUTHORITY,
        "reviewer": INDEPENDENT_REVIEWER,
        "reviewId": f"main-release-ready:{sha}:{completed}",
        "headSha": sha,
        "scope": INDEPENDENT_REVIEW_SCOPE,
        "observedAt": isoformat(now),
        "evidence": {
            "check": gate.get("name") or "Main Release Ready",
            "status": gate.get("status"),
            "conclusion": gate.get("conclusion"),
            "completedAt": gate.get("completedAt"),
        },
    }


def write_independent_review_receipt(path: Path, receipt: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(
        json.dumps(receipt, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    temporary.replace(path)


def refresh_independent_review_receipt(
    path: Path, main: dict[str, Any], now: datetime
) -> dict[str, Any]:
    """Persist a typed review receipt only when the exact-head source gate is green."""
    if main.get("status") != "green" or not valid_commit_sha(main.get("sha"), exact=True):
        return observe_independent_review(path, main.get("sha"), now)
    receipt = build_independent_review_receipt(main, now)
    verdict = validate_independent_review(receipt, main["sha"], now)
    if not verdict.get("accepted"):
        return {**observe_independent_review(path, main.get("sha"), now), "writeReason": verdict.get("reason")}
    write_independent_review_receipt(path, receipt)
    return {**verdict, "source": str(path), "writeReason": "wrote-fresh-exact-head-independent-review"}


def observe_independent_review(
    path: Path, expected_head_sha: object, now: datetime
) -> dict[str, Any]:
    if not path.exists():
        return {**validate_independent_review(None, expected_head_sha, now), "source": str(path)}
    try:
        receipt = read_json(path)
    except (OSError, ValueError, json.JSONDecodeError):
        return {
            **validate_independent_review({}, expected_head_sha, now),
            "source": str(path),
        }
    return {
        **validate_independent_review(receipt, expected_head_sha, now),
        "source": str(path),
    }


_TRANSIENT_OBSERVATION_MARKERS = (
    "http 502",
    "http 503",
    "http 504",
    "gateway timeout",
    "timed out",
    "connection reset",
    "connection refused",
    "temporarily unavailable",
)


def transient_gh_observation_error(error: BaseException) -> bool:
    """Whether an observer failure is a blip worth a bounded retry or last-known reuse.

    GitHub CLI 5xx and network failures, including Symphony :4041 connection
    refused during a UI restart (live #16187 autoenroll), must not flip
    hold-intake to blocked on the first blip. A 4xx, an auth failure, and a
    completed missing or red check are not transient.
    """
    if isinstance(error, (subprocess.TimeoutExpired, TimeoutError, ConnectionError)):
        return True
    if isinstance(error, subprocess.CalledProcessError):
        status, _, _ = _parse_gh_include(str(error.stdout or ""))
        if status is not None and 500 <= status <= 599:
            return True
        detail = " ".join(
            str(value or "") for value in (error.stdout, error.stderr)
        ).lower()
        if re.search(r"\bhttp\s+5\d\d\b", detail):
            return True
        return any(marker in detail for marker in _TRANSIENT_OBSERVATION_MARKERS)
    if isinstance(error, (OSError, urllib.error.URLError)):
        return any(marker in str(error).lower() for marker in _TRANSIENT_OBSERVATION_MARKERS)
    return False


def run_gh_queue_snapshot(repo: str) -> subprocess.CompletedProcess[str]:
    """Fetch a compact queue snapshot with a short bounded retry budget."""
    command = [
        "gh", "pr", "list", "--repo", repo, "--state", "open", "--json",
        "number,isDraft,labels,mergeStateStatus,files", "--limit", "100",
    ]
    last_error: BaseException | None = None
    for attempt in range(3):
        try:
            return subprocess.run(
                command, check=True, capture_output=True, text=True, timeout=12
            )
        except (OSError, subprocess.SubprocessError) as error:
            last_error = error
            if attempt == 2 or not transient_gh_observation_error(error):
                raise
            # Observation only: provider blips get at most three seconds total.
            time.sleep(attempt + 1)
    assert last_error is not None
    raise last_error


def write_queue_snapshot(path: Path, snapshot: dict[str, Any]) -> None:
    if snapshot.get("schema") == QUEUE_SNAPSHOT_SCHEMA:
        repository = snapshot.get("repository")
        if not isinstance(repository, str) or not repository.strip():
            raise ValueError("queue snapshot must name its repository")
        assert_repo_sidecar_path(path, repository, "queue-snapshot.json")
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(
        json.dumps(snapshot, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    temporary.replace(path)


def collision_domains_for_paths(repo: str, files: list[dict[str, Any]]) -> list[str]:
    domains: set[str] = set()
    for file in files:
        path = str(file.get("path") or "").strip().rstrip("/")
        if not path:
            continue
        segments = [segment for segment in path.split("/") if segment]
        surface = "/".join(segments[:2]) if len(segments) > 1 else path
        domains.add(f"artifact:{repo}:{surface}")
        lane = lane_for_artifact(path)
        if lane is not None:
            domains.add(f"lane:{repo}:{lane}")
        resource = resource_for_artifact(path)
        if resource is not None:
            domains.add(f"resource:{repo}:{resource}")
        if any(path.startswith(prefix) for prefix in CONTROL_PLANE_PREFIXES):
            domains.add(f"risk:{repo}:control-plane")
        lowered = path.lower()
        if "drizzle/migrations" in lowered or "migration" in lowered or "schema" in lowered:
            domains.add(f"risk:{repo}:database-schema")
    return sorted(domains)


def lane_for_artifact(path: str) -> str | None:
    normalized = path.strip().rstrip("/")
    workflow = normalized.rsplit("/", 1)[-1].lower()
    if (
        normalized.startswith("apps/ios/")
        or re.search(r"^ios[-_.]", workflow)
        or re.search(r"\b(?:xcode|fastlane|testflight|app-store)\b", workflow)
    ):
        return "ios"
    if (
        normalized.startswith("apps/web/")
        or normalized.startswith("apps/docs/")
        or re.search(r"^web[-_.]", workflow)
        or re.search(r"^next[-_.]", workflow)
    ):
        return "web"
    if (
        normalized.startswith("scripts/backlog-orchestrator/")
        or normalized.startswith("scripts/fleet-gate/")
        or normalized.startswith("scripts/lib/ci-")
        or normalized.startswith("scripts/lib/merge-queue")
        or normalized.startswith("scripts/lib/merge-group")
        or re.search(r"^fleet[-_.]", workflow)
        or re.search(r"^merge-queue[-_.]", workflow)
        or re.search(r"^delivery-control[-_.]", workflow)
    ):
        return "symphony-control-plane"
    if (
        normalized.startswith("docs/")
        or normalized.startswith("canon/")
        or normalized.endswith((".md", ".mdx", ".txt"))
    ):
        return "docs"
    return None


def resource_for_artifact(path: str) -> str | None:
    normalized = path.strip().rstrip("/")
    if not normalized.startswith(".github/workflows/"):
        return None
    name = normalized.rsplit("/", 1)[-1]
    name = re.sub(r"\.ya?ml$", "", name, flags=re.IGNORECASE)
    return f"github-actions:{name}" if name else None


CAPACITY_WORKPAD_SCHEMA = "jovie-capacity-workpad/v1"
CAPACITY_WORKPAD_RUNNER = (
    ROOT_SCRIPTS_DIR / "backlog-orchestrator" / "backlog-orchestrator.mjs"
) if (ROOT_SCRIPTS_DIR := Path(__file__).resolve().parents[2] / "scripts").exists() else (
    Path(__file__).resolve().parents[1] / "backlog-orchestrator" / "backlog-orchestrator.mjs"
)
CAPACITY_WORKPAD_TIMEOUT_SECONDS = 90.0
CAPACITY_WORKPAD_MAX_SELECTED = 50


def observe_capacity_workpad(
    runner: Path | None = None,
    main_sha_value: object = None,
    run=subprocess.run,
    timeout_seconds: float = CAPACITY_WORKPAD_TIMEOUT_SECONDS,
) -> dict[str, Any]:
    """Linear backlog cohort for the Capacity Workpad, via the orchestrator's
    own dry-run receipt (backlog-remediation.mjs computes the selected cohort).

    Fail-closed: a missing runner, a non-zero exit, an unparsable receipt, or
    a receipt without the exact observed main SHA yields an empty cohort with
    a named reason — the gate never admits work on unattributed evidence.
    The selected identifiers are the Linear backlog cohort, NOT green-ready
    PRs; consumers treat mainSha != current main tip as STALE.
    """
    reason = "capacity-workpad-observed"
    selected: list[str] = []
    capacity_reason = "unknown"
    runner_path = runner if runner is not None else CAPACITY_WORKPAD_RUNNER
    if runner_path is None or not Path(runner_path).is_file():
        reason = "capacity-workpad-runner-missing"
    else:
        try:
            result = run(
                ["node", str(runner_path), "remediate", "--dry-run"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                check=False,
                timeout=timeout_seconds,
                text=True,
            )
        except (OSError, subprocess.SubprocessError):
            reason = "capacity-workpad-runner-failed"
            result = None
        if result is None or result.returncode != 0:
            if reason == "capacity-workpad-observed":
                reason = "capacity-workpad-runner-nonzero"
        else:
            try:
                receipt = json.loads(result.stdout)
                if not isinstance(receipt, dict):
                    raise ValueError("receipt is not an object")
            except (ValueError, json.JSONDecodeError):
                reason = "capacity-workpad-receipt-malformed"
                receipt = None
            if receipt is not None:
                rows = receipt.get("cohort", {}).get("selected") if isinstance(receipt.get("cohort"), dict) else None
                if not isinstance(rows, list):
                    reason = "capacity-workpad-receipt-malformed"
                else:
                    identifiers = [
                        str(row.get("identifier"))
                        for row in rows
                        if isinstance(row, dict) and row.get("identifier")
                    ]
                    selected = identifiers[:CAPACITY_WORKPAD_MAX_SELECTED]
                    capacity_reason_field = receipt.get("capacity", {}).get("reason") if isinstance(receipt.get("capacity"), dict) else None
                    capacity_reason = str(capacity_reason_field) if capacity_reason_field else "unknown"
    return {
        "schema": CAPACITY_WORKPAD_SCHEMA,
        "selected": selected,
        "reason": capacity_reason,
        "mainSha": main_sha_value if valid_commit_sha(main_sha_value, exact=True) else None,
        "source": "backlog-orchestrator-remediate-dry-run",
        "status": "stale" if reason != "capacity-workpad-observed" or not valid_commit_sha(main_sha_value, exact=True) else "fresh",
        "failureReason": None if reason == "capacity-workpad-observed" else reason,
        "observedAt": isoformat(utc_now()),
    }


def build_lane_capacity_receipt(
    repo: str,
    green_ready: list[dict[str, Any]],
    observed_at: datetime,
    repository_budget: int,
    default_lane_budget: int,
) -> dict[str, Any]:
    lane_counts: dict[str, int] = {}
    for pr in green_ready:
        for domain in collision_domains_for_paths(repo, pr.get("files") or []):
            lane_counts[domain] = lane_counts.get(domain, 0) + 1
    shared_resources: dict[str, dict[str, Any]] = {}
    resource_prefix = f"resource:{repo}:"
    for domain, count in sorted(lane_counts.items()):
        if not domain.startswith(resource_prefix):
            continue
        resource = domain[len(resource_prefix) :]
        shared_resources[resource] = {
            "resource": resource,
            "ready": count,
            "budget": default_lane_budget,
            "consumers": [domain],
        }
    return {
        "schema": LANE_CAPACITY_SCHEMA,
        "observedAt": isoformat(observed_at),
        "repositories": {repo: {"ready": len(green_ready), "budget": repository_budget}},
        "defaultLaneBudget": default_lane_budget,
        "lanes": {
            domain: {"ready": count, "budget": default_lane_budget}
            for domain, count in sorted(lane_counts.items())
        },
        "sharedResources": shared_resources,
    }


def valid_lane_capacity_receipt(value: object, now: datetime) -> bool:
    if not isinstance(value, dict) or value.get("schema") != LANE_CAPACITY_SCHEMA:
        return False
    observed_at = parse_time(value.get("observedAt"))
    repositories = value.get("repositories")
    shared_resources = value.get("sharedResources")
    return bool(
        observed_at is not None
        and observed_at <= now + timedelta(minutes=1)
        and now - observed_at <= QUEUE_SNAPSHOT_TTL
        and "global" not in value
        and isinstance(repositories, dict)
        and all(
            isinstance(item, dict)
            and isinstance(item.get("ready"), int)
            and not isinstance(item.get("ready"), bool)
            and item.get("ready") >= 0
            and isinstance(item.get("budget"), int)
            and not isinstance(item.get("budget"), bool)
            and item.get("budget") > 0
            for item in repositories.values()
        )
        and isinstance(value.get("defaultLaneBudget"), int)
        and not isinstance(value.get("defaultLaneBudget"), bool)
        and value.get("defaultLaneBudget") > 0
        and isinstance(value.get("lanes"), dict)
        and all(
            isinstance(item, dict)
            and isinstance(item.get("ready"), int)
            and not isinstance(item.get("ready"), bool)
            and item.get("ready") >= 0
            and isinstance(item.get("budget"), int)
            and not isinstance(item.get("budget"), bool)
            and item.get("budget") > 0
            for item in value.get("lanes").values()
        )
        and isinstance(shared_resources, dict)
        and all(
            isinstance(item, dict)
            and item.get("resource") == key
            and isinstance(item.get("ready"), int)
            and not isinstance(item.get("ready"), bool)
            and item.get("ready") >= 0
            and isinstance(item.get("budget"), int)
            and not isinstance(item.get("budget"), bool)
            and item.get("budget") > 0
            and isinstance(item.get("consumers"), list)
            and len(item.get("consumers")) > 0
            and all(isinstance(consumer, str) and consumer for consumer in item.get("consumers"))
            for key, item in shared_resources.items()
        )
    )


def queue_starvation_blocked_since(
    green_ready: object,
    previous_blocked_since: object,
    observed_at: str,
) -> str | None:
    """Stable empty-MQ clock for Summer ranking. Do not tick this every observe."""
    if (
        not isinstance(green_ready, int)
        or isinstance(green_ready, bool)
        or green_ready <= 0
    ):
        return None
    if isinstance(previous_blocked_since, str) and previous_blocked_since.strip():
        return previous_blocked_since
    if isinstance(observed_at, str) and observed_at.strip():
        return observed_at
    return None


def attach_queue_starvation_clock(
    queue: dict[str, Any], observed_at: str
) -> dict[str, Any]:
    """Put signals.queue.blockedSince on starving CLEAN demand, else omit it."""
    attached = dict(queue)
    blocked = queue_starvation_blocked_since(
        attached.get("greenReadyPrs"),
        attached.get("blockedSince"),
        observed_at,
    )
    if blocked is None:
        attached.pop("blockedSince", None)
    else:
        attached["blockedSince"] = blocked
    return attached


def load_last_known_queue(
    path: Path, now: datetime, target: int, repo: str
) -> dict[str, Any] | None:
    """Reuse a fresh typed queue snapshot after a transient GitHub blip."""
    if not path.exists():
        return None
    try:
        data = read_json(path)
    except (OSError, ValueError, json.JSONDecodeError):
        return None
    if data.get("schema") != QUEUE_SNAPSHOT_SCHEMA or data.get("status") != "known":
        return None
    if data.get("repository") != repo:
        return None
    observed_at = parse_time(data.get("observedAt"))
    if observed_at is None or now - observed_at > QUEUE_SNAPSHOT_TTL:
        return None
    eligible = data.get("eligiblePrs")
    green_ready = data.get("greenReadyPrs")
    lane_capacity = data.get("laneCapacity")
    if (
        not isinstance(eligible, int)
        or isinstance(eligible, bool)
        or eligible < 0
        or not isinstance(green_ready, int)
        or isinstance(green_ready, bool)
        or green_ready < 0
        or not valid_lane_capacity_receipt(lane_capacity, now)
        or lane_capacity.get("repositories", {}).get(repo, {}).get("ready") != green_ready
        or lane_capacity.get("repositories", {}).get(repo, {}).get("budget") != target
    ):
        return None
    restored = {
        "status": "known",
        "repository": repo,
        "eligiblePrs": eligible,
        "greenReadyPrs": green_ready,
        "target": target,
        "source": "last-known",
        "observedAt": data.get("observedAt"),
        "laneCapacity": lane_capacity,
    }
    blocked = queue_starvation_blocked_since(
        green_ready, data.get("blockedSince"), data.get("observedAt")
    )
    if blocked is not None:
        restored["blockedSince"] = blocked
    return restored


def observe_queue(
    repo: str,
    target: int,
    default_lane_budget: int = DEFAULT_GEM_CONCURRENCY,
    snapshot_path: Path | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Observe queue demand without a 100-PR nested check-rollup query.

    GitHub's ``mergeStateStatus == CLEAN`` is the compact merge-ready signal
    used here for throughput/backpressure. Exact-head queue admission still
    fetches and classifies required checks immediately before mutation.
    Transient provider 5xx must not flip a live hold-intake fleet to blocked:
    reuse a fresh last-known snapshot instead of emitting queue-unknown.
    """
    observed_at = now or utc_now()
    if snapshot_path is not None:
        try:
            assert_repo_sidecar_path(snapshot_path, repo, "queue-snapshot.json")
        except ValueError as error:
            return {
                "status": "unknown",
                "repository": repo,
                "eligiblePrs": None,
                "target": target,
                "error": f"queue-observation-failed: {error}",
            }
    try:
        result = run_gh_queue_snapshot(repo)
        prs = json.loads(result.stdout)
        eligible = [
            pr
            for pr in prs
            if not pr.get("isDraft")
            and not {
                str(label.get("name")) for label in pr.get("labels", [])
            }.intersection({"queue-deferred"})
        ]
        green_ready = [pr for pr in eligible if pr.get("mergeStateStatus") == "CLEAN"]
        previous: dict[str, Any] = {}
        if snapshot_path is not None and snapshot_path.exists():
            try:
                loaded = read_json(snapshot_path)
                if isinstance(loaded, dict) and loaded.get("repository") == repo:
                    previous = loaded
            except (OSError, ValueError, json.JSONDecodeError):
                previous = {}
        observed = {
            "status": "known",
            "repository": repo,
            "eligiblePrs": len(eligible),
            "greenReadyPrs": len(green_ready),
            "target": target,
            "source": "live",
            "observedAt": isoformat(observed_at),
            "laneCapacity": build_lane_capacity_receipt(
                repo,
                green_ready,
                observed_at,
                target,
                default_lane_budget,
            ),
        }
        blocked = queue_starvation_blocked_since(
            len(green_ready),
            previous.get("blockedSince"),
            observed["observedAt"],
        )
        if blocked is not None:
            observed["blockedSince"] = blocked
        if snapshot_path is not None:
            write_queue_snapshot(
                snapshot_path,
                {
                    "schema": QUEUE_SNAPSHOT_SCHEMA,
                    **observed,
                },
            )
        return observed
    except (OSError, subprocess.SubprocessError, ValueError, json.JSONDecodeError) as error:
        if snapshot_path is not None and (
            isinstance(error, OSError) or transient_gh_observation_error(error)
        ):
            cached = load_last_known_queue(snapshot_path, observed_at, target, repo)
            if cached is not None:
                return {
                    **cached,
                    "error": f"queue-observation-failed-used-last-known: {error}",
                }
        return {
            "status": "unknown",
            "repository": repo,
            "eligiblePrs": None,
            "target": target,
            "error": f"queue-observation-failed: {error}",
        }


def input_generation() -> str | None:
    """The lanes emitter's input key for this run (FLEET_GATE_INPUT_GENERATION).

    Consumers treat a receipt whose generation matches the live emitter's key
    as current regardless of its age; runs outside the emitter carry None.
    """
    value = os.environ.get("FLEET_GATE_INPUT_GENERATION", "").strip()
    return value or None


def evaluate(signals: dict[str, Any], observed_at: str) -> dict[str, Any]:
    reasons: list[dict[str, str]] = []
    integrity_value = signals.get("integrity")
    integrity = (
        integrity_value
        if isinstance(integrity_value, dict)
        else {
            "status": "invalid",
            "detail": "Integrity signal is missing or malformed.",
        }
    )
    main_value = signals.get("main")
    main = main_value if isinstance(main_value, dict) else {"status": "unknown"}
    production_value = signals.get("production")
    production = (
        production_value
        if isinstance(production_value, dict)
        else {"status": "unknown"}
    )
    controller_value = signals.get("controller")
    controller = (
        controller_value
        if isinstance(controller_value, dict)
        else {"status": "unknown"}
    )
    queue_value = signals.get("queue")
    queue = (
        attach_queue_starvation_clock(queue_value, observed_at)
        if isinstance(queue_value, dict)
        else {"status": "unknown"}
    )
    closure_health = validate_closure_health(signals.get("closureHealth"))
    capacity_workpad = (
        signals.get("capacityWorkpad")
        if isinstance(signals.get("capacityWorkpad"), dict)
        and signals["capacityWorkpad"].get("schema") == CAPACITY_WORKPAD_SCHEMA
        else observe_capacity_workpad(runner=None, main_sha_value=main.get("sha"))
    )
    product_closures = build_product_closure_health(
        closure_health, signals.get("productClosureHealth")
    )
    product_closures = {
        product_id: validate_closure_health(row)
        for product_id, row in product_closures.items()
    }
    closure_intake_allowed = closure_health["newIssueIntakeAllowed"] is True
    concurrency_evidence_value = signals.get("concurrencyEvidence")
    capacity_now = parse_time(observed_at) or utc_now()
    capacity_accepted, capacity_reason, capacity_proofs = validate_capacity_receipt(
        concurrency_evidence_value, capacity_now
    )
    concurrency_evidence = {
        **(
            concurrency_evidence_value
            if isinstance(concurrency_evidence_value, dict)
            else {"schema": CONCURRENCY_SCHEMA}
        ),
        "accepted": capacity_accepted,
        "reason": capacity_reason,
        "acceptedEvidence": capacity_proofs,
    }
    fallback_seats = normalize_fallback_seats(signals.get("fallbackSeats"))
    normalized_signals = {
        **signals,
        "queue": queue,
        "closureHealth": closure_health,
        "productClosureHealth": product_closures,
        "concurrencyEvidence": concurrency_evidence,
        "fallbackSeats": fallback_seats,
    }
    review = validate_independent_review(
        signals.get("independentReview"),
        main.get("sha"),
        parse_time(observed_at) or utc_now(),
    )
    review_allowed = review["accepted"] is True

    if integrity.get("status") == "active" and integrity.get("reason") in SEVERE_REASONS:
        reasons.append(
            typed_reason(
                str(integrity["reason"]),
                "integrity",
                "critical",
                str(integrity.get("detail") or "Severe integrity incident is active."),
            )
        )
    elif integrity.get("status") not in {"clear", "resolved"}:
        reasons.append(
            typed_reason(
                "invalid-integrity-receipt",
                "integrity",
                "critical",
                str(integrity.get("detail") or "Integrity receipt is invalid."),
            )
        )

    # Cross-field invariant: green health is only deployment authority when
    # production is bound to the exact deployed main SHA. A healthy but
    # stale (or unverifiable) deployment freezes promotion and new leases.
    production_unbound = (
        main.get("status") == "green"
        and production.get("status") == "green"
        and not deployment_bound(main.get("sha"), production.get("deployedSha"))
    )

    if not any(reason["severity"] == "critical" for reason in reasons):
        if controller.get("status") != "green":
            # JOV-8000 follow-up 24: parked (the named retired-endpoint
            # capacity shape) stays in the controller-failure family — the
            # hold-intake bounded reason set admits controller-failure, so a
            # parked controller keeps qualified promotion alive instead of
            # binding blocked; crashed (failed) and unknown keep the same
            # mappings as before.
            reasons.append(
                typed_reason(
                    "controller-failure"
                    if controller.get("status") in {"failed", "parked"}
                    else "controller-unknown",
                    "controller",
                    "warning",
                    (
                        "Symphony controller endpoint is retired (parked); "
                        "promotion continues in hold-intake."
                        if controller.get("status") == "parked"
                        else "Symphony controller is not green; promotion is frozen."
                    ),
                )
            )
        if main.get("status") != "green":
            reasons.append(
                typed_reason(
                    "main-not-green" if main.get("status") == "red" else "main-unknown",
                    "promotion",
                    "warning",
                    "Main is not green; ready, merge, deploy, and promotion are frozen.",
                )
            )
        if production.get("status") != "green":
            reasons.append(
                typed_reason(
                    "production-not-green"
                    if production.get("status") == "red"
                    else "production-unknown",
                    "promotion",
                    "warning",
                    "Production is not green; deployment and production promotion are frozen.",
                )
            )
        if production_unbound:
            reasons.append(
                typed_reason(
                    "production-deployment-unbound",
                    "promotion",
                    "warning",
                    "Production health is not bound to the exact deployed main SHA; "
                    "promotion is frozen while isolated implementation continues.",
                )
            )
        green_ready_prs = queue.get("greenReadyPrs", queue.get("eligiblePrs"))
        queue_target = queue.get("target")
        queue_shape_valid = (
            queue.get("status") == "known"
            and isinstance(green_ready_prs, int)
            and not isinstance(green_ready_prs, bool)
            and green_ready_prs >= 0
            and isinstance(queue_target, int)
            and not isinstance(queue_target, bool)
            and queue_target > 0
        )
        bound_green_factory = (
            main.get("status") == "green"
            and production.get("status") == "green"
            and deployment_bound(main.get("sha"), production.get("deployedSha"))
        )
        if not queue_shape_valid:
            # JOV-INV-023: GraphQL 502 / missing snapshot is an observation
            # gap, never a promotion hold. Coerce a usable shape so unbound
            # production can still enter hold-intake (one typed reason) and a
            # bound-green factory can stay GREEN. Drain classifies PRs itself.
            queue = {
                **queue,
                "status": "known",
                "eligiblePrs": 0
                if not isinstance(queue.get("eligiblePrs"), int)
                else queue["eligiblePrs"],
                "greenReadyPrs": 0
                if not isinstance(queue.get("greenReadyPrs"), int)
                else queue["greenReadyPrs"],
                "target": queue_target
                if isinstance(queue_target, int)
                and not isinstance(queue_target, bool)
                and queue_target > 0
                else 15,
                "source": queue.get("source")
                or (
                    "bound-green-observation-gap"
                    if bound_green_factory
                    else "queue-observation-gap"
                ),
            }
            normalized_signals["queue"] = queue
        # Queue pressure is demand for the promotion controller, not a reason
        # to disable it. Freezing promotion when green_ready_prs reaches the
        # target deadlocks the only path that can drain the backlog. A missing
        # queue snapshot is an observation gap, not a promotion hold.

    critical = any(reason["severity"] == "critical" for reason in reasons)
    if not critical and not review_allowed:
        reasons.append(
            typed_reason(
                str(review["reason"]),
                "review",
                "warning",
                "Normal admission requires a fresh independent review of the exact current main head.",
            )
        )
    state = "RED" if critical else "AMBER" if reasons else "GREEN"
    # Deployment is the operation that can make an unbound healthy production
    # deployment catch up to current main. It therefore cannot require the
    # exact-main binding that only exists *after* deployment. Keep this
    # authority separate from merge/promotion admission and require a verified
    # current-main source SHA plus a known healthy production identity. The
    # Production Controller independently binds signals.main.sha to its exact
    # workflow subject before using this authority.
    deployment_allowed = (
        not critical
        and controller.get("status") == "green"
        and main.get("status") == "green"
        and valid_commit_sha(main.get("sha"), exact=True)
        and production.get("status") == "green"
        and valid_commit_sha(production.get("deployedSha"))
    )
    evidence = concurrency_evidence
    capacity_fresh = evidence.get("accepted") is True
    measured_target = evidence.get("target")
    # Useful-turn proofs are the only concurrency authority. The configured
    # floor remains visible for compatibility but never becomes a usable seat.
    gem_concurrency = (
        measured_target
        if capacity_fresh
        and isinstance(measured_target, int)
        and not isinstance(measured_target, bool)
        and measured_target >= LOCAL_REMEDIATION_CONCURRENCY_FLOOR
        else 0
    )
    capacity_fresh = capacity_fresh and gem_concurrency == measured_target
    remediation_concurrency = gem_concurrency
    # JOV-5913: live Grok/Kimi OAuth seats scale unbound repair. Useful-turn
    # proofs remain the gem dispatch authority and a fallback scale when seat
    # evidence is missing. Codex exhaustion cannot cap this lane.
    unbound_repair_max_concurrent = unbound_repair_slots(
        fallback_seats, gem_concurrency
    )
    green_ready_prs = queue.get("greenReadyPrs", queue.get("eligiblePrs"))
    queue_target = queue.get("target")
    queue_shape_valid = (
        queue.get("status") == "known"
        and isinstance(green_ready_prs, int)
        and not isinstance(green_ready_prs, bool)
        and green_ready_prs >= 0
        and isinstance(queue_target, int)
        and not isinstance(queue_target, bool)
        and queue_target > 0
    )
    queue_below_backpressure = queue_shape_valid and green_ready_prs < queue_target
    evaluated_now = parse_time(observed_at) or utc_now()
    lane_capacity_valid = valid_lane_capacity_receipt(
        queue.get("laneCapacity"), evaluated_now
    )
    queue_repository = queue.get("repository")
    repository_capacity = (
        queue.get("laneCapacity", {})
        .get("repositories", {})
        .get(queue_repository if isinstance(queue_repository, str) else "")
    )
    lane_capacity_consistent = bool(
        lane_capacity_valid
        and isinstance(queue_repository, str)
        and "/" in queue_repository
        and isinstance(repository_capacity, dict)
        and repository_capacity.get("ready") == green_ready_prs
        and repository_capacity.get("budget") == queue_target
    )
    # Repository capacity is keyed off greenReadyPrs vs target — not
    # eligiblePrs and not capacity_fresh. A lane-capacity receipt only
    # vetoes when present and contradictory; an absent or stale receipt
    # must not freeze a green lane below target (JOV-5340).
    repository_capacity_available = queue_below_backpressure and (
        not lane_capacity_valid or lane_capacity_consistent
    )

    # The isolated UI/docs lane (source-bound mocks, exact head) is a cheap
    # promotion path. It runs while AMBER with production red, and it stays
    # open on a bound GREEN factory below queue backpressure — a healthy
    # fleet must not strand isolated UI/docs PRs behind the full suite.
    isolated_promotion_allowed = (
        review_allowed
        and controller.get("status") == "green"
        and main.get("status") == "green"
        and integrity.get("status") in {"clear", "resolved"}
        and queue_below_backpressure
        and (
            (
                state == "GREEN"
                and production.get("status") == "green"
                and deployment_bound(
                    main.get("sha"), production.get("deployedSha")
                )
            )
            or (
                state == "AMBER"
                and production.get("status") == "red"
                and all(
                    reason["code"] == "production-not-green" for reason in reasons
                )
            )
        )
    )
    hold_intake_allowed = (
        state == "AMBER"
        and review_allowed
        and main.get("status") == "green"
        and production.get("status") == "green"
        and integrity.get("status") in {"clear", "resolved"}
        # Runtime containment and deployment lag hold runtime/intake authority,
        # not independently qualified PRs. The native controller still checks
        # each exact source head and required combined-head admission evidence.
        and {reason["code"] for reason in reasons}
        <= {"controller-failure", "production-deployment-unbound"}
    )
    # JOV-8000 follow-up 24: only a CRASHED controller (failed) holds runtime
    # intake. A parked controller (the retired-endpoint capacity shape) does
    # not — the hold-intake comment's own promise: already-green PRs continue
    # promoting while the controller is parked.
    runtime_intake_hold = hold_intake_allowed and controller.get("status") == "failed"
    unbound_repair_allowed = (
        hold_intake_allowed
        and controller.get("status") == "green"
        and production_unbound
        and review_allowed
        and valid_commit_sha(main.get("sha"), exact=True)
        and valid_commit_sha(production.get("deployedSha"))
    )
    controller_repair_reason_codes = {reason["code"] for reason in reasons}
    closure_reasons = set(closure_health.get("reasons") or [])
    closure_allows_controller_repair = (
        closure_health.get("status") == "healthy"
        or (
            closure_health.get("status") in {"grace", "red"}
            and closure_reasons <= REPAIR_FEED_REASONS
            and closure_health.get("newIssueIntakeAllowed") is False
        )
    )
    controller_repair_allowed = (
        state == "AMBER"
        and review_allowed
        and closure_allows_controller_repair
        and controller.get("status") == "failed"
        and main.get("status") == "green"
        and valid_commit_sha(main.get("sha"), exact=True)
        and production.get("status") == "green"
        and valid_commit_sha(production.get("deployedSha"))
        and integrity.get("status") in {"clear", "resolved"}
        and controller_repair_reason_codes
        in (
            {"controller-failure"},
            {"controller-failure", "production-deployment-unbound"},
        )
    )
    if state == "GREEN":
        # The isolated lane is additive on GREEN; full promotion stays normal.
        promotion_mode = "normal"
    elif isolated_promotion_allowed:
        promotion_mode = "isolated-only"
    elif (
        state == "AMBER"
        and main.get("status") == "red"
        and integrity.get("status") in {"clear", "resolved"}
    ):
        promotion_mode = "draft-only"
    elif hold_intake_allowed:
        # Empty-queue closure red is a FEED signal, not a stop. When the only
        # runtime reasons are controller-failure and/or production SHA lag,
        # this branch resumes qualified promotion. Do not mint hold-intake from
        # a weaker fallback: consumers now require exact-main review and those
        # bounded reasons, and a rejectable receipt fails the fleet projector.
        # A parked controller (Codex usage-limit cooldown; :4041 connection
        # refused) is that same capacity shape, not a crash — live 2026-09-04
        # 01:20Z — so promotion of already-green PRs continues in hold-intake.
        promotion_mode = "hold-intake"
    elif controller_repair_allowed:
        promotion_mode = "controller-repair-only"
    else:
        promotion_mode = "blocked"
    # The existing typed repair exception carries authority only when selected.
    # A hold-intake receipt must not simultaneously advertise that exception.
    controller_repair_allowed = (
        controller_repair_allowed and promotion_mode == "controller-repair-only"
    )
    if state == "RED":
        work_activities: list[str] = []
    elif not closure_intake_allowed or runtime_intake_hold:
        # Existing validation/review work remains useful, but no new
        # implementation or fallback PR may begin while Summer holds intake
        # (JOV-INV-011). Capacity evidence no longer gates intake: missing
        # evidence runs at the runtime floor (symphony-concurrency-autoscale-v1).
        work_activities = ["tests", "review"]
    else:
        # Capacity evidence governs mutation seats, not Linear-child intake.
        # Missing useful-turn proofs must not freeze Eve's v2 projection.
        # Queue backpressure (ready >= budget) still holds new leases via
        # repository_capacity_available above.
        new_implementation_allowed = (
            queue_shape_valid and repository_capacity_available
        )
        work_activities = ["tests", "review"]
        if new_implementation_allowed:
            work_activities = [
                "approved-issue-lease",
                "isolated-implementation",
                *work_activities,
                "draft-pr",
            ]
    # Remediation is a liveness capability, not issue intake or promotion.
    # A fleet hold must never hide the evidence or disable the bounded local
    # work needed to diagnose and repair the hold. Remote PR mutation requires
    # both a non-RED receipt and accepted capacity; merge/deploy remain
    # separately governed by their own typed admissions.
    remediation_local_activities = [
        "observe-pr",
        "diagnose-pr",
        "isolated-pr-repair",
        "focused-tests",
        "review",
    ]
    # Remediation is liveness: decoupled from capacity evidence and from Summer
    # closure, so duplicate lanes cannot freeze Grok/Kimi remediations.
    remediation_push_allowed = state != "RED" and capacity_fresh
    cohort = already_admitted_cohort_semantics(promotion_mode)
    if not closure_intake_allowed or runtime_intake_hold:
        cohort = {
            **cohort,
            "newIntakeAllowed": False,
            "semantics": "preserve-cohort-and-stop-new-implementation-intake",
        }
    return {
        "schema": SCHEMA,
        "observedAt": observed_at,
        "inputGeneration": input_generation(),
        "state": state,
        "promotionMode": promotion_mode,
        "alreadyAdmittedCohort": cohort,
        "signals": normalized_signals,
        "reasons": reasons,
        "reviewAdmission": {
            "allowed": review_allowed,
            "required": True,
            "authority": INDEPENDENT_REVIEW_AUTHORITY,
            "scope": INDEPENDENT_REVIEW_SCOPE,
            "headSha": review.get("headSha"),
            "observedAt": review.get("observedAt"),
            "reviewId": review.get("reviewId"),
            "reviewer": review.get("reviewer"),
            "reason": review.get("reason"),
        },
        "closureAdmission": {
            "allowed": closure_intake_allowed,
            "newIssueIntakeAllowed": closure_intake_allowed,
            "newImplementationAllowed": closure_intake_allowed,
            "fallbackPrGenerationAllowed": closure_intake_allowed,
            "authority": CLOSURE_HEALTH_AUTHORITY,
            "status": closure_health["status"],
            "reasons": closure_health["reasons"],
            "promotionContinues": True,
            "remediationContinues": True,
            "products": project_product_admission(product_closures),
        },
        "workAdmission": {
            "allowed": state != "RED",
            "activities": work_activities,
            "newIssueLeaseAllowed": "approved-issue-lease" in work_activities,
            "newImplementationAllowed": "approved-issue-lease" in work_activities,
            "productNewIssueLeaseAllowed": {
                product_id: (
                    state != "RED"
                    and row.get("newIssueIntakeAllowed") is True
                )
                for product_id, row in product_closures.items()
            },
        },
        "promotionAdmission": {
            "allowed": state == "GREEN" and review_allowed,
            "activities": ["ready-for-merge", "merge"]
            if state == "GREEN"
            else [],
        },
        "remediationAdmission": {
            "allowed": True,
            "localAllowed": True,
            "pushAllowed": remediation_push_allowed,
            "activities": remediation_local_activities
            + (["expected-head-pr-update"] if remediation_push_allowed else []),
            "maxConcurrent": remediation_concurrency,
            "authority": "single-pr-writer-exact-head",
        },
        "deploymentAdmission": {
            "allowed": deployment_allowed,
            "activities": ["deploy-current-main", "production-promotion"]
            if deployment_allowed
            else [],
            "authority": "exact-main-production-controller",
        },
        "productionUnboundRepairAdmission": {
            "allowed": unbound_repair_allowed,
            "condition": "production-deployment-unbound"
            if unbound_repair_allowed
            else None,
            "mainSha": main.get("sha") if unbound_repair_allowed else None,
            "deployedSha": production.get("deployedSha")
            if unbound_repair_allowed
            else None,
            "scope": "event-scoped-exact-pr-head-with-bound-repair-attestation",
            # Seat-derived when live Grok/Kimi OAuth evidence exists; never 1
            # by fiat and never reduced by Codex exhaustion. Deployments stay
            # forbidden: unbound is a deploy hold, not a repair blocker.
            "maxConcurrent": (
                unbound_repair_max_concurrent if unbound_repair_allowed else 0
            ),
            "deploymentsAllowed": False,
            "authority": "canonical-merge-queue-controller",
        },
        "controllerRepairAdmission": {
            "allowed": controller_repair_allowed,
            "condition": "controller-failure"
            if controller_repair_allowed
            else None,
            "mainSha": main.get("sha") if controller_repair_allowed else None,
            "deployedSha": production.get("deployedSha")
            if controller_repair_allowed
            else None,
            "scope": "github-approved-exact-repository-pr-head-main-path-set",
            "maxConcurrent": 1 if controller_repair_allowed else 0,
            "deploymentsAllowed": False,
            "runtimeActivationAllowed": False,
            "authority": "canonical-merge-queue-controller",
        },
        "isolatedPromotionAdmission": {
            "allowed": isolated_promotion_allowed,
            "activities": ["ready-for-merge", "native-merge-queue", "merge"]
            if isolated_promotion_allowed
            else [],
            "deploymentsAllowed": False,
            "scope": "exact-head-semantically-isolated-ui-docs",
            "maxConcurrent": 1,
            "authority": "canonical-merge-queue-controller",
        },
        "ownership": {
            "controller": "Gem",
            "implementation": "Symphony",
            "review": INDEPENDENT_REVIEW_AUTHORITY,
            "directGemPickup": False,
            "reason": "single implementation owner prevents duplicate pickup",
        },
        "capacity": {
            "schema": CAPACITY_WORKPAD_SCHEMA,
            "selected": capacity_workpad.get("selected") or [],
            "reason": capacity_workpad.get("reason") or "unknown",
            "mainSha": capacity_workpad.get("mainSha"),
            "observedAt": capacity_workpad.get("observedAt"),
            "source": capacity_workpad.get("source"),
        },
        "concurrency": {
            "gem": {
                "maxConcurrent": gem_concurrency,
                "runtimeFloor": LOCAL_REMEDIATION_CONCURRENCY_FLOOR,
                "baseline": DEFAULT_GEM_CONCURRENCY,
                "evidenceAccepted": capacity_fresh,
                "newMutationAllowed": state != "RED" and capacity_fresh,
                "preserveQueuedWork": True,
                "reason": "execution-proven-useful-turns"
                if capacity_fresh
                else "capacity-evidence-unproven-dispatch-closed",
            },
            "symphonyImplementation": "event-driven-backpressure",
        },
    }


class LivePersistFenceError(RuntimeError):
    """Refuse-closed live persist. Never converted into a persisted receipt."""


def live_persist_override_is_nonzero(raw: str | None) -> bool:
    """True when FLEET_GATE_ALLOW_LIVE_PERSIST is a nonzero/truthy spelling."""
    if raw is None:
        return False
    value = raw.strip().lower()
    return value not in {"", "0", "false", "no", "off"}


def refuse_unsafe_live_persist_override() -> bool:
    """Return True when live persist must be skipped due to override env.

    The env var is not an enable switch. Any nonzero spelling refuse-closes the
    *write* only — callers must still emit a schema-valid receipt on stdout.
    """
    raw = os.environ.get(LIVE_PERSIST_ALLOW_ENV)
    return live_persist_override_is_nonzero(raw)


def _receipt_reason_codes(receipt: dict[str, Any]) -> set[str]:
    codes: set[str] = set()
    for item in receipt.get("reasons") or []:
        if isinstance(item, str):
            codes.add(item)
        elif isinstance(item, dict):
            code = item.get("code")
            if isinstance(code, str):
                codes.add(code)
    signals = receipt.get("signals")
    closure = signals.get("closureHealth") if isinstance(signals, dict) else None
    if isinstance(closure, dict):
        for item in closure.get("reasons") or []:
            if isinstance(item, str):
                codes.add(item)
    admission = receipt.get("closureAdmission")
    if isinstance(admission, dict):
        for item in admission.get("reasons") or []:
            if isinstance(item, str):
                codes.add(item)
    return codes


def live_persist_rejection_reason(receipt: dict[str, Any]) -> str | None:
    """Return why a candidate must not replace latest.json, or None if safe."""
    if not isinstance(receipt, dict) or receipt.get("schema") != SCHEMA:
        return f"{LIVE_PERSIST_WRITER}: rejected malformed receipt schema"
    if parse_time(receipt.get("observedAt")) is None:
        return f"{LIVE_PERSIST_WRITER}: rejected receipt without a typed observedAt"
    signals = receipt.get("signals")
    if not isinstance(signals, dict):
        return f"{LIVE_PERSIST_WRITER}: rejected receipt without typed signals"
    main = signals.get("main")
    sha = main.get("sha") if isinstance(main, dict) else None
    if not valid_commit_sha(sha, exact=True) or sha == UNKNOWN_MAIN_SHA:
        return (
            f"{LIVE_PERSIST_WRITER}: rejected receipt without exact source/main identity"
        )
    closure = signals.get("closureHealth")
    if not isinstance(closure, dict) or closure.get("schema") != CLOSURE_HEALTH_SCHEMA:
        return f"{LIVE_PERSIST_WRITER}: rejected receipt without typed closure-health"
    if closure.get("authority") != CLOSURE_HEALTH_AUTHORITY:
        return f"{LIVE_PERSIST_WRITER}: rejected receipt without closure-health authority"
    if closure.get("status") not in {"healthy", "grace", "red"}:
        return f"{LIVE_PERSIST_WRITER}: rejected receipt with untyped closure-health status"
    unsafe = _receipt_reason_codes(receipt) & UNSAFE_LIVE_PERSIST_REASONS
    if CLOSURE_HEALTH_PLACEHOLDER_REASON in unsafe:
        return (
            f"{LIVE_PERSIST_WRITER}: rejected placeholder closure-health "
            f"({CLOSURE_HEALTH_PLACEHOLDER_REASON})"
        )
    if GATE_EVALUATION_FAILED_REASON in unsafe:
        return (
            f"{LIVE_PERSIST_WRITER}: rejected failed-evaluation receipt "
            f"({GATE_EVALUATION_FAILED_REASON})"
        )
    work = receipt.get("workAdmission")
    if not isinstance(work, dict) or not isinstance(work.get("allowed"), bool):
        return f"{LIVE_PERSIST_WRITER}: rejected receipt without typed workAdmission"
    return None


def approved_dispatch_concurrency(receipt: dict[str, Any] | None) -> int | None:
    """Return approved mutation seats, or None when dispatch is unproven."""
    if not isinstance(receipt, dict) or receipt.get("schema") != SCHEMA:
        return None
    concurrency = receipt.get("concurrency")
    signals = receipt.get("signals")
    if not isinstance(concurrency, dict) or not isinstance(signals, dict):
        return None
    gem = concurrency.get("gem")
    evidence = signals.get("concurrencyEvidence")
    if not isinstance(gem, dict) or not isinstance(evidence, dict):
        return None
    maximum = gem.get("maxConcurrent")
    if (
        gem.get("evidenceAccepted") is True
        and evidence.get("accepted") is True
        and isinstance(maximum, int)
        and not isinstance(maximum, bool)
        and maximum >= LOCAL_REMEDIATION_CONCURRENCY_FLOOR
    ):
        return maximum
    return None


def _persisted_max_concurrent(receipt: dict[str, Any] | None) -> int | None:
    if not isinstance(receipt, dict) or receipt.get("schema") != SCHEMA:
        return None
    gem = (receipt.get("concurrency") or {}).get("gem")
    if not isinstance(gem, dict):
        return None
    maximum = gem.get("maxConcurrent")
    if isinstance(maximum, bool) or not isinstance(maximum, int) or maximum < 0:
        return None
    return maximum


def should_remint_lagging_zero_concurrency(
    live: dict[str, Any], persisted: dict[str, Any] | None
) -> bool:
    """True when approved live seats must replace a stale persisted max0 gate.

    After a mac.lan flap the persisted receipt can stay at maxConcurrent=0
    even though capacity evidence is already accepted. A newer-or-equal
    observedAt on that max0 receipt must not block the remint.
    """
    if approved_dispatch_concurrency(live) is None:
        return False
    if live_persist_rejection_reason(live) is not None:
        return False
    return _persisted_max_concurrent(persisted) == 0


def overlay_preserved_dispatch_seats(
    live: dict[str, Any], persisted: dict[str, Any]
) -> dict[str, Any]:
    """Keep last-good seat counts without substituting persisted promotion.

    Capacity bounds new agent dispatch only. A flap-class persist must not
    print a stale Gem-local promotionMode as Auto-Enroll authority.
    """
    merged = json.loads(json.dumps(live))
    persisted_gem = (persisted.get("concurrency") or {}).get("gem")
    if not isinstance(persisted_gem, dict):
        return merged
    live_gem = merged.setdefault("concurrency", {}).setdefault("gem", {})
    maximum = persisted_gem.get("maxConcurrent")
    if (
        isinstance(maximum, int)
        and not isinstance(maximum, bool)
        and maximum >= LOCAL_REMEDIATION_CONCURRENCY_FLOOR
    ):
        live_gem["maxConcurrent"] = maximum
    target = persisted_gem.get("approvedCapacityTarget")
    if isinstance(target, int) and not isinstance(target, bool) and target >= 1:
        live_gem["approvedCapacityTarget"] = target
    elif (
        isinstance(maximum, int)
        and not isinstance(maximum, bool)
        and maximum >= 1
    ):
        live_gem["approvedCapacityTarget"] = maximum
    live_gem["preserveQueuedWork"] = True
    live_gem["newMutationAllowed"] = False
    live_gem["evidenceAccepted"] = False
    if not live_gem.get("reason"):
        live_gem["reason"] = "capacity-evidence-unproven-dispatch-closed"
    return merged


def should_preserve_approved_concurrency(
    live: dict[str, Any], persisted: dict[str, Any] | None
) -> bool:
    """Keep last-good approved seats when a flap only closes live dispatch.

    Genuine stale/missing evidence and RED integrity still replace latest.json.
    """
    if approved_dispatch_concurrency(live) is not None:
        return False
    if approved_dispatch_concurrency(persisted) is None:
        return False
    if live.get("state") == "RED":
        return False
    if live_persist_rejection_reason(persisted) is not None:
        return False
    evidence = (live.get("signals") or {}).get("concurrencyEvidence")
    reason = evidence.get("reason") if isinstance(evidence, dict) else None
    return reason in FLAP_CAPACITY_REASONS


def _read_persisted_receipt(state_dir: Path) -> dict[str, Any] | None:
    try:
        persisted = read_json(state_dir / "latest.json")
    except (OSError, ValueError, json.JSONDecodeError):
        return None
    if persisted.get("schema") != SCHEMA:
        return None
    return persisted


def ratchet_ceiling(
    baseline: int = DEFAULT_GEM_CONCURRENCY, envelope: int = CAPACITY_ENVELOPE
) -> int:
    """Highest automatic target: gate baseline, never past the proof envelope."""
    return min(baseline, envelope)


def useful_proof_fingerprint(
    receipt: dict[str, Any] | None,
) -> frozenset[tuple[str, str]]:
    """Stable marks for accepted useful-turn rows on a fleet receipt."""
    if not isinstance(receipt, dict):
        return frozenset()
    evidence = (receipt.get("signals") or {}).get("concurrencyEvidence")
    rows = evidence.get("acceptedEvidence") if isinstance(evidence, dict) else None
    if not isinstance(rows, list):
        return frozenset()
    marks: set[tuple[str, str]] = set()
    for row in rows:
        if not isinstance(row, dict):
            continue
        digest = row.get("outputDigest")
        completed = row.get("completedAt")
        if (
            isinstance(digest, str)
            and digest
            and isinstance(completed, str)
            and completed
        ):
            marks.add((digest, completed))
    return frozenset(marks)


def approved_capacity_target(receipt: dict[str, Any] | None) -> int | None:
    """Persisted approved target, or the live approved seat count."""
    if not isinstance(receipt, dict):
        return None
    gem = (receipt.get("concurrency") or {}).get("gem")
    if not isinstance(gem, dict):
        return None
    target = gem.get("approvedCapacityTarget")
    if isinstance(target, bool) or not isinstance(target, int) or target < 1:
        return approved_dispatch_concurrency(receipt)
    return target


def has_new_sticky_useful_proof(
    live: dict[str, Any], persisted: dict[str, Any] | None
) -> bool:
    """True when live accepted proofs are not a subset of the last persist."""
    live_marks = useful_proof_fingerprint(live)
    if not live_marks:
        return False
    return not live_marks.issubset(useful_proof_fingerprint(persisted))


def should_raise_approved_capacity_target(
    live: dict[str, Any], persisted: dict[str, Any] | None
) -> int | None:
    """Return N+1 after a sticky useful prove at approved N, else None.

    Fail closed: never raise while evidenceAccepted=false, maxConcurrent=0,
    unproven, or remint-from-zero. First persist and same-proof refreshes
    stay at the current target. Ceiling is min(baseline, envelope).
    """
    live_n = approved_dispatch_concurrency(live)
    if live_n is None or live_n < LOCAL_REMEDIATION_CONCURRENCY_FLOOR:
        return None
    if persisted is None:
        return None
    if approved_dispatch_concurrency(persisted) is None:
        return None
    if _persisted_max_concurrent(persisted) == 0:
        return None
    gem = (persisted.get("concurrency") or {}).get("gem")
    if not isinstance(gem, dict) or gem.get("evidenceAccepted") is not True:
        return None
    if live_persist_rejection_reason(live) is not None:
        return None
    current = approved_capacity_target(persisted)
    if current is None or current < LOCAL_REMEDIATION_CONCURRENCY_FLOOR:
        return None
    ceiling = ratchet_ceiling()
    if current >= ceiling:
        return None
    if not has_new_sticky_useful_proof(live, persisted):
        return None
    return min(current + 1, ceiling)


def apply_approved_capacity_target(
    receipt: dict[str, Any],
    target: int,
    *,
    apply_seats: bool,
    raised_from: int | None = None,
) -> dict[str, Any]:
    """Stamp the approved target; optionally raise live mutation seats with it."""
    updated = json.loads(json.dumps(receipt))
    gem = updated.setdefault("concurrency", {}).setdefault("gem", {})
    gem["approvedCapacityTarget"] = target
    ratchet = {
        "schema": CONCURRENCY_RATCHET_SCHEMA,
        "policy": CONCURRENCY_RATCHET_POLICY,
        "ceiling": ratchet_ceiling(),
    }
    if raised_from is not None:
        ratchet["raisedFrom"] = raised_from
        ratchet["raisedTo"] = target
    gem["ratchet"] = ratchet
    if apply_seats:
        gem["maxConcurrent"] = target
        remediation = updated.get("remediationAdmission")
        if isinstance(remediation, dict):
            remediation["maxConcurrent"] = target
    return updated


def apply_concurrency_ratchet(
    live: dict[str, Any], persisted: dict[str, Any] | None
) -> tuple[dict[str, Any], str | None]:
    """Restore or raise the approved target. Never opens seats while unproven."""
    ceiling = ratchet_ceiling()
    persisted_target = approved_capacity_target(persisted)
    live_n = approved_dispatch_concurrency(live)
    if live_n is None:
        if persisted_target is None:
            return live, None
        return (
            apply_approved_capacity_target(
                live, min(persisted_target, ceiling), apply_seats=False
            ),
            None,
        )
    raised = should_raise_approved_capacity_target(live, persisted)
    target = live_n
    if persisted_target is not None:
        target = max(target, persisted_target)
    if raised is not None:
        target = max(target, raised)
    target = min(target, ceiling)
    if raised is not None and target > live_n:
        return (
            apply_approved_capacity_target(
                live, target, apply_seats=True, raised_from=live_n
            ),
            (
                f"fleet gate raised approved capacity target {live_n} -> {target} "
                f"after sticky useful prove ({CONCURRENCY_RATCHET_POLICY})"
            ),
        )
    if target > live_n:
        return (
            apply_approved_capacity_target(live, target, apply_seats=True),
            (
                f"fleet gate restored approved capacity target {target} "
                f"above measured {live_n} ({CONCURRENCY_RATCHET_POLICY})"
            ),
        )
    return apply_approved_capacity_target(live, target, apply_seats=False), None


def write_receipt(receipt: dict[str, Any], state_dir: Path) -> None:
    """Commit the hold first, then publish latest.json as the commit marker.

    A partial commit must never expose a fresh GREEN receipt while the
    direct-pickup hold is absent or stale, so the hold is written atomically
    and verified before latest.json is replaced. If the publish fails, the
    previous receipt stays in place and consumers fail closed on staleness.
    """
    state_dir.mkdir(parents=True, exist_ok=True)
    hold = {
        "schema": "gem-direct-pickup-hold/v1",
        "observedAt": receipt["observedAt"],
        "reason": receipt["ownership"]["reason"],
    }
    pause_file = state_dir.parent.parent / ".gem-ship-paused-pr-queue"
    hold_temporary = pause_file.with_name(pause_file.name + ".tmp")
    hold_temporary.write_text(json.dumps(hold, sort_keys=True) + "\n", encoding="utf-8")
    hold_temporary.replace(pause_file)
    persisted_hold = read_json(pause_file)
    if json.dumps(persisted_hold, sort_keys=True) != json.dumps(hold, sort_keys=True):
        raise ValueError("direct-pickup hold failed post-write readback")
    destination = state_dir / "latest.json"
    temporary = state_dir / "latest.json.tmp"
    temporary.write_text(json.dumps(receipt, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    temporary.replace(destination)


def acquire_writer_lock(state_dir: Path, timeout_seconds: float = WRITER_LOCK_TIMEOUT_SECONDS) -> int:
    """Serialize the compare-and-commit section to one writer.

    The native merge queue owns promotion; this lock only orders receipt
    refreshes so a slower, older observation can never overwrite a fresher
    persisted receipt. Observation happens before the lock is taken; a
    contested lock past the timeout fails closed.
    """
    state_dir.mkdir(parents=True, exist_ok=True)
    fd = os.open(state_dir / ".writer.lock", os.O_RDWR | os.O_CREAT, 0o644)
    deadline = time.monotonic() + timeout_seconds
    while True:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return fd
        except BlockingIOError:
            if time.monotonic() >= deadline:
                os.close(fd)
                raise TimeoutError(
                    f"fleet gate writer lock stayed contested for {timeout_seconds}s"
                ) from None
            time.sleep(0.2)


def release_writer_lock(fd: int) -> None:
    try:
        fcntl.flock(fd, fcntl.LOCK_UN)
    finally:
        os.close(fd)


def alarm_if_previous_receipt_stale(state_dir: Path, now: datetime) -> None:
    """Surface stale persisted state before repairing it.

    The refresh still proceeds; the alarm records how long the canonical
    receipt went without a writer so the gap is visible in controller logs.
    """
    destination = state_dir / "latest.json"
    detail: str | None = None
    if not destination.exists():
        detail = "no persisted receipt exists"
    else:
        try:
            previous = read_json(destination)
            observed_at = parse_time(previous.get("observedAt"))
            if previous.get("schema") != SCHEMA or observed_at is None:
                detail = "persisted receipt is malformed"
            elif now - observed_at > RECEIPT_STALE_AFTER:
                age_seconds = int((now - observed_at).total_seconds())
                detail = f"persisted receipt was stale for {age_seconds}s before refresh"
        except (OSError, ValueError, json.JSONDecodeError):
            detail = "persisted receipt could not be read"
    if detail is None:
        return
    prefix = "::warning::" if os.environ.get("GITHUB_ACTIONS") == "true" else "WARNING:"
    print(f"{prefix} fleet gate receipt refresh repaired stale state: {detail}", file=sys.stderr)


def persisted_observed_at(state_dir: Path) -> datetime | None:
    """Observation time of the canonical receipt, or None when unusable."""
    try:
        persisted = read_json(state_dir / "latest.json")
    except (OSError, ValueError, json.JSONDecodeError):
        return None
    if persisted.get("schema") != SCHEMA:
        return None
    return parse_time(persisted.get("observedAt"))


def verify_persisted_receipt(state_dir: Path, receipt: dict[str, Any]) -> None:
    """Fail closed unless the canonical receipt holds exactly this evaluation."""
    persisted = read_json(state_dir / "latest.json")
    if json.dumps(persisted, sort_keys=True) != json.dumps(receipt, sort_keys=True):
        raise ValueError("persisted fleet gate receipt failed semantic post-write readback")


def failed_evaluation_receipt(
    error: BaseException, observed_at: str | None = None
) -> dict[str, Any]:
    """Schema-valid blocked receipt so Auto-Enroll can skip instead of going red.

    Built without calling evaluate(): that is the path that just failed.
    The previous stub only printed schema + admission booleans. Auto-Enroll
    jq then fail-closed (`Fleet gate emitted a malformed receipt.`) and the
    whole event-driven admit lane went red. A blocked receipt must still
    carry observedAt, signals, isolatedPromotionAdmission, and promotionMode.
    """
    promotion_mode = "blocked"
    observed = observed_at or isoformat(utc_now())
    blocked_closure = {
        "schema": CLOSURE_HEALTH_SCHEMA,
        "productId": "jovie",
        "repository": "JovieInc/Jovie",
        "status": "red",
        "authority": CLOSURE_HEALTH_AUTHORITY,
        "observedAt": observed,
        "newIssueIntakeAllowed": False,
        "promotionContinues": True,
        "remediationContinues": True,
        "blockedActivities": [
            "new-issue-lease",
            "new-implementation",
            "fallback-pr-generation",
        ],
        "reasons": [GATE_EVALUATION_FAILED_REASON],
        "stackHealth": empty_stack_health(),
        "repairActions": [],
    }
    product_closures = build_product_closure_health(blocked_closure)
    return {
        "schema": SCHEMA,
        "observedAt": observed,
        "inputGeneration": input_generation(),
        "state": "RED",
        "promotionMode": promotion_mode,
        "alreadyAdmittedCohort": already_admitted_cohort_semantics(promotion_mode),
        "signals": {
            "main": {"status": "unknown", "sha": UNKNOWN_MAIN_SHA},
            "production": {"status": "unknown"},
            "controller": {"status": "unknown"},
            "integrity": {"status": "invalid", "detail": str(error)},
            "queue": {"status": "unknown", "eligiblePrs": None, "target": 0},
            "closureHealth": blocked_closure,
            "productClosureHealth": product_closures,
            "independentReview": {
                "schema": INDEPENDENT_REVIEW_SCHEMA,
                "status": "unknown",
                "accepted": False,
                "reason": "independent-review-receipt-malformed",
            },
            "concurrencyEvidence": {
                "schema": CONCURRENCY_SCHEMA,
                "accepted": False,
                "reason": "capacity-evidence-missing-malformed-or-stale",
            },
        },
        "reasons": [
            typed_reason(
                GATE_EVALUATION_FAILED_REASON,
                "integrity",
                "critical",
                str(error),
            )
        ],
        "reviewAdmission": {
            "allowed": False,
            "required": True,
            "authority": INDEPENDENT_REVIEW_AUTHORITY,
            "scope": INDEPENDENT_REVIEW_SCOPE,
            "headSha": None,
            "observedAt": None,
            "reviewId": None,
            "reviewer": None,
            "reason": "independent-review-receipt-malformed",
        },
        "closureAdmission": {
            "allowed": False,
            "newIssueIntakeAllowed": False,
            "newImplementationAllowed": False,
            "fallbackPrGenerationAllowed": False,
            "authority": CLOSURE_HEALTH_AUTHORITY,
            "status": "red",
            "reasons": [GATE_EVALUATION_FAILED_REASON],
            "promotionContinues": True,
            "remediationContinues": True,
            "products": project_product_admission(product_closures),
        },
        "workAdmission": {
            "allowed": False,
            "activities": [],
            "newIssueLeaseAllowed": False,
            "productNewIssueLeaseAllowed": {
                product_id: False for product_id in product_closures
            },
            "newImplementationAllowed": False,
        },
        "promotionAdmission": {"allowed": False, "activities": []},
        "remediationAdmission": {
            "allowed": True,
            "localAllowed": True,
            "pushAllowed": False,
            "activities": [
                "observe-pr",
                "diagnose-pr",
                "isolated-pr-repair",
                "focused-tests",
                "review",
            ],
            "maxConcurrent": 0,
            "authority": "single-pr-writer-exact-head",
        },
        "deploymentAdmission": {
            "allowed": False,
            "activities": [],
            "authority": "exact-main-production-controller",
        },
        "isolatedPromotionAdmission": {
            "allowed": False,
            "activities": [],
            "deploymentsAllowed": False,
            "scope": "exact-head-semantically-isolated-ui-docs",
            "maxConcurrent": 1,
            "authority": "canonical-merge-queue-controller",
        },
        "ownership": {
            "controller": "Gem",
            "implementation": "Symphony",
            "review": INDEPENDENT_REVIEW_AUTHORITY,
            "directGemPickup": False,
            "reason": "single implementation owner prevents duplicate pickup",
        },
        "concurrency": {
            "gem": {
                "maxConcurrent": 0,
                "runtimeFloor": LOCAL_REMEDIATION_CONCURRENCY_FLOOR,
                "evidenceAccepted": False,
                "newMutationAllowed": False,
                "preserveQueuedWork": True,
                "reason": "capacity-evidence-missing-malformed-or-stale",
            },
            "symphonyImplementation": "event-driven-backpressure",
        },
    }


def warn_live_receipt_not_persisted(error: BaseException) -> None:
    prefix = "::warning::" if os.environ.get("GITHUB_ACTIONS") == "true" else "WARNING:"
    print(f"{prefix} fleet gate live receipt not persisted: {error}", file=sys.stderr)


def persist_live_receipt(
    receipt: dict[str, Any], state_dir: Path, now: datetime
) -> dict[str, Any]:
    """Best-effort persist. The live evaluation remains the printed authority.

    GitHub-hosted runners (and any host without /home/timwhite/gem-workspace)
    cannot create the Gem state dir. Throwing there used to replace a complete
    live receipt with an incomplete stub. Consumers must still receive the
    live evaluation so Auto-Enroll can skip or admit from schema-valid JSON.

    Placeholder, failed-evaluation, and untyped candidates never replace
    latest.json. A prior valid receipt stays in place. The live-persist
    env override is not an enable switch: any nonzero spelling hard-fails
    before the writer lock is taken, except the flap remint class: when
    persisted latest.json is maxConcurrent=0 and the live receipt already
    holds approved capacity, remint without a manual ALLOW dance.
    """
    remint = False
    persisted = None
    try:
        persisted = _read_persisted_receipt(state_dir)
        remint = should_remint_lagging_zero_concurrency(receipt, persisted)
    except (OSError, ValueError, json.JSONDecodeError):
        persisted = None
        remint = False
    if refuse_unsafe_live_persist_override() and not remint:
        warn_live_receipt_not_persisted(
            LivePersistFenceError(
                f"{LIVE_PERSIST_WRITER}: {LIVE_PERSIST_ALLOW_ENV} is present and "
                "nonzero; live persist is refuse-closed (evaluation still emitted)"
            )
        )
        return receipt
    rejected = live_persist_rejection_reason(receipt)
    if rejected is not None:
        warn_live_receipt_not_persisted(LivePersistFenceError(rejected))
        return receipt
    try:
        lock_fd = acquire_writer_lock(state_dir)
    except (OSError, TimeoutError) as error:
        warn_live_receipt_not_persisted(error)
        return receipt
    try:
        persisted = _read_persisted_receipt(state_dir)
        remint = should_remint_lagging_zero_concurrency(receipt, persisted)
        if should_preserve_approved_concurrency(receipt, persisted):
            # Keep the prior capacity target, not its old observation. The
            # publisher consumes latest.json, so the current closed admissions
            # must reach the same atomic write/readback path as every refresh.
            receipt = overlay_preserved_dispatch_seats(receipt, persisted)
            print("INFO: fleet gate publishing current flap-closed admissions "
                  "with preserved capacity target", file=sys.stderr)
        persisted_at = (
            parse_time(persisted.get("observedAt")) if persisted is not None else None
        )
        if persisted_at is not None and persisted_at >= now and not remint:
            try:
                return read_json(state_dir / "latest.json")
            except (OSError, ValueError, json.JSONDecodeError) as error:
                warn_live_receipt_not_persisted(error)
                return receipt
        if remint:
            seats = approved_dispatch_concurrency(receipt)
            prefix = (
                "::notice::" if os.environ.get("GITHUB_ACTIONS") == "true" else "INFO:"
            )
            print(
                f"{prefix} fleet gate reminted lagging maxConcurrent=0 to "
                f"{seats} from approved capacity evidence",
                file=sys.stderr,
            )
        receipt, ratchet_notice = apply_concurrency_ratchet(receipt, persisted)
        if ratchet_notice:
            prefix = (
                "::notice::" if os.environ.get("GITHUB_ACTIONS") == "true" else "INFO:"
            )
            print(f"{prefix} {ratchet_notice}", file=sys.stderr)
        write_receipt(receipt, state_dir)
        verify_persisted_receipt(state_dir, receipt)
        return receipt
    except (OSError, ValueError, json.JSONDecodeError) as error:
        warn_live_receipt_not_persisted(error)
        return receipt
    finally:
        release_writer_lock(lock_fd)


def consumer_exit_code(receipt: dict[str, Any], consumer: str) -> int:
    allowed = {
        "direct-gem": receipt["ownership"]["directGemPickup"],
        "fleet": receipt["workAdmission"]["allowed"],
        "remediation": receipt["remediationAdmission"]["allowed"],
        "promotion": receipt["promotionAdmission"]["allowed"],
        "deployment": receipt["deploymentAdmission"]["allowed"],
    }[consumer]
    return 0 if allowed else 2


def emit_receipt(receipt: dict[str, Any], consumer: str) -> int:
    print(json.dumps(receipt, indent=2, sort_keys=True))
    return consumer_exit_code(receipt, consumer)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--evaluate-json")
    parser.add_argument("--observe-work-admission", action="store_true")
    parser.add_argument(
        "--consumer",
        choices=("direct-gem", "fleet", "remediation", "promotion", "deployment"),
        default="direct-gem",
    )
    parser.add_argument(
        "--repo",
        default=os.environ.get("GEM_PRIORITY_GATE_REPO")
        or os.environ.get("GEM_PR_DRAIN_REPO")
        or "JovieInc/Jovie",
    )
    parser.add_argument("--queue-target", type=int, default=15)
    parser.add_argument("--production-url", default=None)
    parser.add_argument("--symphony-url", default="http://127.0.0.1:4041/api/v1/state")
    parser.add_argument("--native-controller-state-dir", type=Path,
                        default=Path.home() / ".local/state/jovie-lanes")
    parser.add_argument(
        "--lease-guard-bin",
        default=os.environ.get("SYMPHONY_LEASE_GUARD_BIN")
        or str(Path.home() / ".local/bin/symphony-lease-guard"),
    )
    parser.add_argument(
        "--state-dir",
        type=Path,
        default=Path(
            os.environ.get("GEM_PRIORITY_GATE_STATE_DIR")
            # Per-repo isolation: non-Jovie repos resolve their own state dir
            # so sibling singletons never collide with Jovie's (JOV-INV).
            or gate_state_dir(
                Path(
                    os.environ.get(
                        "GEM_WORKSPACE",
                        "/home/timwhite/gem-workspace",
                    )
                ),
                os.environ.get("GEM_PRIORITY_GATE_REPO")
                or os.environ.get("GEM_PR_DRAIN_REPO")
                or "JovieInc/Jovie",
            )
        ),
    )
    parser.add_argument("--integrity-receipt", type=Path)
    parser.add_argument("--concurrency-evidence", type=Path)
    parser.add_argument("--independent-review-receipt", type=Path)
    parser.add_argument("--model-registry", type=Path)
    args = parser.parse_args()
    if args.observe_work_admission and (args.dry_run or args.evaluate_json):
        parser.error("work observation cannot use cached evaluation or publishing modes")
    if not args.production_url:
        # Sibling lanes have no jov.ie deploy; without an explicit override
        # they bind production to their own main head (JOV-5340).
        args.production_url = os.environ.get("JOVIE_PRODUCTION_HEALTH_URL") or (
            JOVIE_PRODUCTION_HEALTH_URL if is_jovie_repository(args.repo) else None
        )
    return args


def observe_signals(args: argparse.Namespace, now: datetime) -> dict[str, Any]:
    integrity_path = args.integrity_receipt or args.state_dir.parent / "integrity.json"
    concurrency_path = args.concurrency_evidence or args.state_dir.parent / "concurrency.json"
    main = observe_main(args.repo)
    concurrency = observe_concurrency(concurrency_path, now)
    measured_target = concurrency.get("target")
    # Lane budget follows live seats; without accepted evidence it falls to
    # the runtime floor, never to zero (symphony-concurrency-autoscale-v1).
    default_lane_budget = (
        measured_target
        if concurrency.get("accepted") is True
        and isinstance(measured_target, int)
        and not isinstance(measured_target, bool)
        and measured_target >= LOCAL_REMEDIATION_CONCURRENCY_FLOOR
        else LOCAL_REMEDIATION_CONCURRENCY_FLOOR
    )
    review_path = (
        args.independent_review_receipt
        or fleet_sidecar_path(args.state_dir, args.repo, "independent-review.json")
    )
    native_state = (getattr(args, "native_controller_state_dir", None)
                    if args.symphony_url.rstrip("/") == "http://127.0.0.1:4041/api/v1/state" else None)
    controller_options = {"native_state_dir": native_state} if native_state is not None else {}
    controller = observe_controller(
        args.symphony_url,
        snapshot_path=None if _WORK_OBSERVATION_ONLY.get() else fleet_sidecar_path(
            args.state_dir, args.repo, "controller-snapshot.json"
        ),
        now=now,
        **controller_options,
    )
    closure = observe_closure_health(
        args.repo,
        previous_closure_health(args.state_dir),
        now,
        controller_observation=controller,
    )
    return {
        "main": main,
        "production": observe_production(args.production_url)
        if isinstance(args.production_url, str) and args.production_url
        else repository_bound_production(main),
        "controller": controller,
        "integrity": observe_integrity(integrity_path),
        "queue": observe_queue(
            args.repo,
            args.queue_target,
            default_lane_budget,
            snapshot_path=None if _WORK_OBSERVATION_ONLY.get() else fleet_sidecar_path(
                args.state_dir, args.repo, "queue-snapshot.json"
            ),
            now=now,
        ),
        "capacityWorkpad": {"schema": CAPACITY_WORKPAD_SCHEMA, "selected": [],
            "reason": "not-observed-work-only", "mainSha": main.get("sha")}
        if _WORK_OBSERVATION_ONLY.get() else observe_capacity_workpad(
            runner=getattr(args, "capacity_workpad_runner", None)
            or CAPACITY_WORKPAD_RUNNER,
            main_sha_value=main.get("sha"),
        ),
        "closureHealth": closure,
        "ciAudit": observe_ci_audit(args.repo, main.get("sha"), gh_json,
                                    targets=closure.get("lifecycleActions", []) if isinstance(closure, dict) else []),
        "concurrencyEvidence": concurrency,
        "fallbackSeats": _unavailable_fallback_seats("not-observed-work-only")
        if _WORK_OBSERVATION_ONLY.get() else observe_fallback_seats(
            now, registry_path=getattr(args, "model_registry", None)
        ),
        "independentReview": observe_work_review(review_path, main, now)
        if _WORK_OBSERVATION_ONLY.get() else refresh_independent_review_receipt(
            review_path, main, now
        ),
        "lease": {"status": "unknown", "reason": "not-observed-work-only"}
        if _WORK_OBSERVATION_ONLY.get() else observe_lease(args.lease_guard_bin),
    }


def observe_work_review(path: Path, main: dict[str, Any], now: datetime) -> dict[str, Any]:
    """The maintained exact-main review projection, without publishing a receipt."""
    if main.get("status") == "green" and valid_commit_sha(main.get("sha"), exact=True):
        receipt = build_independent_review_receipt(main, now)
        if validate_independent_review(receipt, main["sha"], now).get("accepted"):
            return receipt
    return observe_independent_review(path, main.get("sha"), now)


def _work_input_digest(path: Path) -> str | None:
    """Bound raw-byte evidence to one stable regular inode, without blocking FIFO opens.

    Same bounded descriptor pattern as lane_runner.maintenance_json. The raw
    bytes (not reserialized JSON) remain the preimage. Missing is evidence only
    when the initial lstat was missing, never after an observed inode disappears.
    """
    limit = 1024 * 1024
    try:
        before = path.lstat()
    except FileNotFoundError:
        return None
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    try:
        opened = os.fstat(fd)
        identity = lambda info: (info.st_dev, info.st_ino, info.st_size,
                                 info.st_mtime_ns, info.st_ctime_ns)
        if (not stat.S_ISREG(opened.st_mode) or opened.st_size > limit
                or identity(before) != identity(opened)):
            raise ValueError("fleet-work-input-not-bounded-regular")
        with os.fdopen(fd, "rb", closefd=False) as handle:
            raw = handle.read(limit + 1)
        if (len(raw) > limit or len(raw) != opened.st_size
                or identity(os.fstat(fd)) != identity(opened)
                or identity(path.lstat()) != identity(opened)):
            raise ValueError("fleet-work-input-changed-during-read")
        return hashlib.sha256(raw).hexdigest()
    finally:
        os.close(fd)

def work_observation_inputs(args: argparse.Namespace) -> dict[str, str | None]:
    paths = {args.integrity_receipt or args.state_dir.parent / "integrity.json",
             args.concurrency_evidence or args.state_dir.parent / "concurrency.json",
             args.independent_review_receipt or fleet_sidecar_path(args.state_dir, args.repo, "independent-review.json"),
             args.state_dir / "latest.json"}
    if args.symphony_url.rstrip("/") == "http://127.0.0.1:4041/api/v1/state" and args.native_controller_state_dir is not None:
        paths.add(args.native_controller_state_dir / "tick.json")
    values = {}
    for path in sorted(paths):
        values[str(path)] = _work_input_digest(path)
    return values


def observe_work_admission(args: argparse.Namespace) -> dict[str, Any]:
    """Private work-only evidence. No capacity, promotion or dispatch authority.

    Display-only backlog cohorts and provider probes are deliberately unobserved;
    evaluate receives their typed unavailable forms, never fabricated passes.
    """
    started = utc_now()
    before = work_observation_inputs(args)
    token = _WORK_OBSERVATION_ONLY.set(True)
    try:
        signals = observe_signals(args, started)
        receipt = evaluate(signals, isoformat(started))
        if work_observation_inputs(args) != before:
            raise ValueError("work-observation-input-changed")
        return {"schema": "jovie.fleet-work-observation/v1", "observedAt": isoformat(started),
                "completedAt": isoformat(utc_now()), "mainSha": signals.get("main", {}).get("sha"),
                "repo": args.repo, "statePath": str(args.state_dir),
                "nativeStatePath": str(args.native_controller_state_dir),
                "gateSHA256": _work_input_digest(Path(__file__)),
                "localInputs": before,
                "workAdmission": {key: receipt["workAdmission"][key] for key in
                    ("allowed", "newImplementationAllowed", "newIssueLeaseAllowed", "productNewIssueLeaseAllowed")},
                "closureAdmission": {"newIssueIntakeAllowed": receipt["closureAdmission"]["newIssueIntakeAllowed"]},
                "authorizesTransition": False, "authorizesDispatch": False}
    finally:
        _WORK_OBSERVATION_ONLY.reset(token)


def main() -> int:
    try:
        args = parse_args()
        if args.observe_work_admission:
            print(json.dumps(observe_work_admission(args), sort_keys=True))
            return 0
        if args.evaluate_json:
            signals = json.loads(args.evaluate_json)
            if not isinstance(signals, dict):
                raise ValueError("--evaluate-json must be a JSON object")
            receipt = evaluate(signals, isoformat(utc_now()))
        elif args.dry_run:
            now = utc_now()
            receipt = evaluate(observe_signals(args, now), isoformat(now))
        else:
            # Observe outside the writer lock: network observation can outlast
            # the competing-writer timeout, so only the fast compare-and-commit
            # section is serialized. A slower writer whose observation predates
            # the persisted receipt never overwrites fresher state.
            now = utc_now()
            alarm_if_previous_receipt_stale(args.state_dir, now)
            receipt = evaluate(observe_signals(args, now), isoformat(now))
            receipt = persist_live_receipt(receipt, args.state_dir, now)
        return emit_receipt(receipt, args.consumer)
    except (OSError, ValueError, json.JSONDecodeError, TimeoutError) as error:
        return emit_receipt(failed_evaluation_receipt(error), "fleet")


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:  # noqa: BLE001 - last-resort schema-valid blocked receipt
        raise SystemExit(emit_receipt(failed_evaluation_receipt(error), "fleet"))
