"""Diagnose current merge-group failures bound by the revision hold."""
from __future__ import annotations

import hashlib
import json
import re
import subprocess
from urllib.parse import urlencode

from fix_red_failure_routing import (
    ALIAS_ACTION,
    _ANSI,
    _BUDGET_LOG_TIMESTAMP,
    _LOG_FAILED_PREFIX,
    _failed_queue_jobs,
    _held_queue_run,
    _json_read,
)


_JOB_FAILURE = re.compile(
    r"^(?:Error:|\w*AssertionError\b|(?:Type|Reference|Syntax)Error:|"
    r"FAIL\s|(?:Expected|Received):|not ok\s|.*\berror TS\d+:|.*\.(?:spec|test)\.[cm]?[jt]sx?:)",
    re.IGNORECASE)
_JOB_WRAPPER = re.compile(r"^Process completed with exit code \d+\.?$", re.IGNORECASE)


def _job_lines(text):
    findings = []
    for raw in _ANSI.sub('', text).splitlines():
        line = _BUDGET_LOG_TIMESTAMP.sub('', _LOG_FAILED_PREFIX.sub('', raw, count=1)).strip()
        marked = line.startswith(('##[error]', '::error::'))
        line = re.sub(r'^(?:##\[error\]|::error::)\s*', '', line)
        if line and not _JOB_WRAPPER.fullmatch(line) and (marked or _JOB_FAILURE.match(line)):
            findings.append(line[:320])
    return list(dict.fromkeys(findings))


def queue_snapshot(run, read, repository, classify):
    """Recover leaf-job assertions before formatting or truncating the prompt."""
    jobs = _failed_queue_jobs(run, read, repository, allow_cancelled=True)
    if not jobs or len(jobs) > 12:
        return {'status': 'unavailable', 'jobs': [], 'key': None}
    rows = []
    for job in jobs:
        job_id, name = job.get('id'), job.get('name')
        if type(job_id) is not int or job_id < 1 or not isinstance(name, str) or not name.strip():
            return {'status': 'unavailable', 'jobs': [], 'key': None}
        result = read(['api', f'repos/{repository}/check-runs/{job_id}/annotations?per_page=100'])
        annotations = json.loads(result.stdout or '[]') if result.returncode == 0 else []
        lines = []
        for row in annotations:
            if row.get('annotation_level') != 'failure':
                continue
            message = str(row.get('message') or '')
            if message.strip() and not _JOB_WRAPPER.fullmatch(message.strip()):
                lines.extend(_job_lines(str(row.get('title') or '') + '\n##[error]' + message))
        if not lines:
            log = read(['run', 'view', '--repo', repository, '--job', str(job_id), '--log-failed'])
            if log.returncode == 0:
                lines = _job_lines(log.stdout or '')
        evidence = '\n'.join(lines)
        job_class = classify({'statusCheckRollup': [{'name': name, 'conclusion': 'FAILURE'}]},
                             {name: evidence}) if evidence else {}
        # Preserve the assertion target and expected values. Observed values and source coordinates
        # can move without changing which test/contract failed.
        signature = sorted({re.sub(r':\d+(?::\d+)?(?=\s|$)', ':#', line)
                            for line in lines if not re.match(r'(?i)^received:', line)})
        rows.append({'name': name, 'jobId': job_id, 'lines': lines[:12],
                     'signature': signature, 'class': job_class.get('cls'),
                     'action': job_class.get('action')})
    keys = sorted({(row['name'], line) for row in rows for line in row['signature']})
    if not all(row['signature'] for row in rows):
        status = 'unavailable'
    elif any(row['action'] in {'rerun', 'sync-main', ALIAS_ACTION} for row in rows):
        status = 'shared-or-infra'
    else:
        status = 'classified'
    fingerprint = hashlib.sha256(json.dumps(keys).encode()).hexdigest()[:12] if keys else None
    return {'status': status, 'jobs': rows, 'key': fingerprint}


def _preceding_queue_run(run, read, repository):
    run_id, attempt = run['id'], run['run_attempt']
    if attempt > 1:
        previous = _json_read(read, ['api', f'repos/{repository}/actions/runs/{run_id}/attempts/{attempt - 1}'])
        if previous and previous.get('run_attempt') == attempt - 1 and previous.get('id') == run_id:
            return previous
        return None
    workflow, number = run.get('workflow_id'), run.get('run_number')
    if type(workflow) is not int or type(number) is not int:
        return None
    filters = {'branch': run['head_branch'], 'event': 'merge_group', 'per_page': 10}
    if run.get('created_at'):
        filters['created'] = '<=' + run['created_at']
    query = urlencode(filters)
    listing = _json_read(read, ['api', f'repos/{repository}/actions/workflows/{workflow}/runs?{query}'])
    prior = [row for row in (listing or {}).get('workflow_runs', [])
             if row.get('head_branch') == run['head_branch'] and row.get('event') == 'merge_group'
             and type(row.get('run_number')) is int and row['run_number'] < number]
    return max(prior, key=lambda row: row['run_number'], default=None)


def diagnose_queue(pr, read, repository, classify):
    """Only the revision hold binds current evidence; the preceding run is a comparison."""
    try:
        run = _held_queue_run(pr, read, repository)
        if not run:
            return {'status': 'unavailable', 'reason': 'no failure run bound to this source head'}
        snapshot = queue_snapshot(run, read, repository, classify)
    except (OSError, ValueError, TypeError, KeyError, AttributeError, subprocess.SubprocessError):
        return {'status': 'unavailable', 'reason': 'could not read held failure evidence'}
    snapshot.update(runId=run['id'], attempt=run['run_attempt'], sourceHead=pr['headRefOid'],
                    combinedHead=run['head_sha'], baseHead=run['head_branch'].rsplit('-', 1)[-1],
                    comparison='unavailable')
    try:
        previous = _preceding_queue_run(run, read, repository)
        if previous and previous.get('status') == 'completed':
            if previous.get('conclusion') == 'failure':
                earlier = queue_snapshot(previous, read, repository, classify)
                if snapshot['status'] == earlier['status'] == 'classified':
                    snapshot['comparison'] = 'same' if earlier['key'] == snapshot['key'] else 'changed'
            else:
                snapshot['comparison'] = 'previous-' + str(previous.get('conclusion'))
            snapshot['previousRunId'] = previous['id']
            snapshot['previousAttempt'] = previous['run_attempt']
    except (OSError, ValueError, TypeError, KeyError, AttributeError, subprocess.SubprocessError):
        pass  # Losing historical comparison does not invalidate the held run.
    return snapshot


def queue_excerpt(diagnosis):
    lines = [f"Merge-group run {diagnosis['runId']}, attempt {diagnosis['attempt']}, "
             f"combined head {diagnosis['combinedHead']}.",
             f"Consecutive failure comparison: {diagnosis['comparison']}."]
    if previous := diagnosis.get('previousRunId'):
        lines.append(f"Preceding run {previous}, attempt {diagnosis['previousAttempt']}.")
    for job in diagnosis['jobs']:
        lines.append(f"FAIL {job['name']} (job {job['jobId']})")
        lines.extend(job['lines'])
    return '\n'.join(lines)[:6000]


def repair_excerpt(diagnosis):
    return (
        queue_excerpt(diagnosis)
        + "\n\nPremise to test before source edits: reproduce the same assertion on the failed "
        f"combined head {diagnosis['combinedHead']} and run the same selector on untouched main "
        f"at {diagnosis['baseHead']}. If the assertion also fails on main, report the inherited "
        "failure and leave source alone. If the failure cannot be reproduced or is infrastructure, "
        "record that result without a speculative rewrite. If only the combined head fails, "
        "record the exact failing command and rerun it after repair."
    )
