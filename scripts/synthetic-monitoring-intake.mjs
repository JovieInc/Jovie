#!/usr/bin/env node

import { appendFileSync } from 'node:fs';
import { createGitHubClient } from '../packages/api-client/github.ts';
import {
  addLinearIssueComment,
  closeLinearIssueByFingerprint,
  logRemediationDryRun,
  remediationTriggersEnabled,
  upsertLinearIssueByTitleFingerprint,
} from './lib/linear-issue-intake.mjs';
import {
  isLinearRateLimited,
  withLinearRateLimitRetry,
} from './lib/linear-rate-limit-retry.mjs';

export const SYNTHETIC_REMEDIATION_KEY = 'synthetic-monitoring';

const SYNTHETIC_WORKFLOW = 'synthetic-monitoring.yml';
const SCHEDULED_DEEP_TITLE = 'Production Synthetic Monitoring (17 */6 * * *)';
const DEEP_JOB_NAME = 'Production Synthetic Tests';
const SHA = /^[a-f0-9]{40}$/;

/**
 * @typedef {{ id: number, head_sha: string, head_branch: string, event: string,
 *   display_title: string, run_attempt: number, created_at: string }} SyntheticRun
 * @typedef {{ id: number, name: string, run_id: number, run_attempt: number,
 *   head_sha: string, status: string, conclusion: string, completed_at: string }} SyntheticJob
 * @typedef {{ rest: (method: 'GET', path: string, body?: undefined, options?: object) =>
 *   Promise<{ status: number, json: () => unknown }> }} RecoveryReader
 */

/**
 * Bind the producing run and the immediately preceding scheduled deep job.
 * Daily workflows and dispatches cannot supply this prior-pass receipt.
 * @param {{ github: RecoveryReader, repository: string, runId: number, sha: string }} options
 */
export async function hasPreviousScheduledSyntheticPass({
  github,
  repository,
  runId,
  sha,
}) {
  if (
    !/^[\w.-]+\/[\w.-]+$/.test(repository) ||
    !Number.isSafeInteger(runId) ||
    runId <= 0 ||
    !SHA.test(sha)
  )
    return false;
  const root = '/repos/' + repository + '/actions';
  /** @param {string} path */
  const read = async path => {
    const response = await github.rest('GET', root + path, undefined, {
      priority: 'poll',
      timeoutMs: 10_000,
      maxAttempts: 2,
      maxWaitMs: 5_000,
    });
    if (response.status !== 200)
      throw new Error('synthetic evidence unavailable');
    return response.json();
  };
  const runs = /** @type {{workflow_runs: SyntheticRun[]}} */ (
    await read(
      '/workflows/' +
        SYNTHETIC_WORKFLOW +
        '/runs?branch=main&event=schedule&per_page=10'
    )
  )?.workflow_runs;
  if (!Array.isArray(runs)) return false;
  const deepRuns = runs.filter(
    run =>
      run?.event === 'schedule' &&
      run.head_branch === 'main' &&
      run.display_title === SCHEDULED_DEEP_TITLE
  );
  const currentIndex = deepRuns.findIndex(run => run.id === runId);
  if (currentIndex < 0) return false;
  const current = deepRuns[currentIndex];
  const previous = deepRuns[currentIndex + 1];
  if (
    current.head_sha !== sha ||
    !previous ||
    !(Date.parse(previous.created_at) < Date.parse(current.created_at)) ||
    ![current, previous].every(
      run =>
        Number.isSafeInteger(run.id) &&
        run.id > 0 &&
        run.run_attempt === 1 &&
        SHA.test(run.head_sha)
    )
  )
    return false;
  const data = /** @type {{ total_count: number, jobs: SyntheticJob[] }} */ (
    await read('/runs/' + previous.id + '/attempts/1/jobs?per_page=100')
  );
  if (!Array.isArray(data?.jobs) || data.total_count !== data.jobs.length)
    return false;
  const jobs = data.jobs.filter(job => job?.name === DEEP_JOB_NAME);
  const job = jobs[0];
  return (
    jobs.length === 1 &&
    Number.isSafeInteger(job.id) &&
    job.id > 0 &&
    job.run_id === previous.id &&
    job.run_attempt === previous.run_attempt &&
    job.head_sha === previous.head_sha &&
    job.status === 'completed' &&
    job.conclusion === 'success' &&
    Number.isFinite(Date.parse(job.completed_at))
  );
}

/** @param {NodeJS.ProcessEnv} env */
function scheduledRecoveryIdentity(env) {
  const id = env.GITHUB_RUN_ID ?? '';
  const sha = env.GITHUB_SHA ?? '';
  return env.GITHUB_EVENT_NAME === 'schedule' &&
    env.GITHUB_RUN_ATTEMPT === '1' &&
    env.TEST_STATUS === 'passed' &&
    env.FLAKY_TESTS === '0' &&
    /^[1-9][0-9]*$/.test(id) &&
    SHA.test(sha)
    ? id + ':1:' + sha
    : '';
}

/**
 * Emit a run-bound prior-pass receipt within the already authorized deep job.
 * The downstream reporter also requires that the entire producing job succeeded.
 * @param {{ env?: NodeJS.ProcessEnv, github?: RecoveryReader }} [options]
 */
export async function writeScheduledSyntheticRecoveryProof({
  env = process.env,
  github,
} = {}) {
  const identity = scheduledRecoveryIdentity(env);
  const token = env.GITHUB_TOKEN || '';
  if (!identity || !env.GITHUB_OUTPUT || (!github && !token)) return;
  let qualified = false;
  try {
    qualified = await hasPreviousScheduledSyntheticPass({
      github: github ?? createGitHubClient({ token }),
      repository: env.GITHUB_REPOSITORY ?? '',
      runId: Number(env.GITHUB_RUN_ID),
      sha: env.GITHUB_SHA ?? '',
    });
  } catch {
    console.warn(
      '::warning title=Synthetic recovery deferred::GitHub job evidence is unavailable.'
    );
  }
  if (qualified)
    appendFileSync(env.GITHUB_OUTPUT, 'recovery_identity=' + identity + '\n');
}

/** Stable remediation key. Failed-test detail lives on the per-run comment. */
export function fingerprintSyntheticFailure(_failedTests) {
  return SYNTHETIC_REMEDIATION_KEY;
}

/**
 * @param {{
 *   testStatus?: string,
 *   flakyCount?: number,
 *   failedRetry?: boolean,
 *   previousConclusion?: string | null,
 *   scheduledRecovery?: boolean,
 *   runAttempt?: number,
 * }} input
 */
export function planSyntheticMonitoringAction({
  testStatus = 'error',
  flakyCount = 0,
  failedRetry = false,
  previousConclusion = null,
  scheduledRecovery = false,
  runAttempt = 1,
} = {}) {
  const attempt = Number(runAttempt) || 1;
  const flakes = Number(flakyCount) || 0;
  if (flakes > 0 && !failedRetry) {
    return { action: 'flake', reason: 'flake' };
  }
  if (attempt > 1 && testStatus === 'passed') {
    return { action: 'flake', reason: 'rerun_passed' };
  }
  if (testStatus === 'passed') {
    if (scheduledRecovery) {
      return { action: 'resolve', reason: 'second_green' };
    }
    return { action: 'hold', reason: 'need_second_green' };
  }
  const red = testStatus === 'failed' || testStatus === 'error';
  if (red && (failedRetry || previousConclusion === 'failure')) {
    return {
      action: 'upsert',
      reason: failedRetry ? 'in_job_retry_failed' : 'consecutive_red',
    };
  }
  if (red) return { action: 'hold', reason: 'need_second_red' };
  return { action: 'hold', reason: 'unknown_status' };
}

export async function fileSyntheticMonitoringLinearIssue({
  failedTests,
  runUrl,
  apiKey = process.env.LINEAR_API_KEY,
  fetchImpl = fetch,
}) {
  const fingerprint = fingerprintSyntheticFailure(failedTests);
  const title = `P0: synthetic monitoring failed (${fingerprint})`;
  const failed = String(failedTests ?? 'unknown').trim() || 'unknown';
  const description = `## Source
- Current issue: ad-hoc
- Source PR: ${runUrl || 'not opened yet'}
- Source branch/session: synthetic-monitoring.yml

## Follow-up
Scheduled production synthetic monitoring failed. Deduped by the stable remediation key.

## Why it matters
A persistently red 6-hour schedule is one missed Slack message away from invisible.

## Classification
Required

## Acceptance criteria or triage question
Reproduce the failed synthetics and keep this issue open until two consecutive scheduled runs are green.

## Dependency
None

Fingerprint: \`${fingerprint}\`

\`\`\`
${failed}
\`\`\`
${runUrl ? `\nRun: ${runUrl}` : ''}`;

  return upsertLinearIssueByTitleFingerprint({
    fingerprint,
    labelKey: SYNTHETIC_REMEDIATION_KEY,
    title,
    description,
    priority: 1,
    reopenTerminal: true,
    apiKey,
    fetchImpl,
  });
}

/**
 * Linear rate limits and incomplete recovery evidence defer Linear work
 * without changing the probe verdict.
 * @param {{ env?: typeof process.env, fetchImpl?: typeof fetch }} [options]
 */
export async function runSyntheticMonitoringIntake({
  env = process.env,
  fetchImpl,
} = {}) {
  const testStatus = env.TEST_STATUS || 'error';
  const flakyCount = Number.parseInt(env.FLAKY_TESTS || '0', 10);
  const failedTests = env.FAILED_TESTS || '';
  const failedRetry = testStatus === 'failed' && failedTests.trim().length > 0;
  const previousConclusion = env.PREVIOUS_CONCLUSION || null;
  const enabled = remediationTriggersEnabled();
  const identity = scheduledRecoveryIdentity(env);
  const scheduledRecovery =
    identity !== '' && env.SYNTHETIC_SCHEDULE_PROOF === identity;
  if (env.GITHUB_OUTPUT && testStatus === 'passed') {
    appendFileSync(
      env.GITHUB_OUTPUT,
      'recovery_qualified=' + scheduledRecovery + '\n'
    );
  }
  const plan = planSyntheticMonitoringAction({
    testStatus,
    flakyCount,
    failedRetry,
    previousConclusion,
    scheduledRecovery,
    runAttempt: Number.parseInt(env.GITHUB_RUN_ATTEMPT || '1', 10),
  });
  if (!enabled) {
    const dry = logRemediationDryRun({
      action: plan.action,
      key: SYNTHETIC_REMEDIATION_KEY,
      fingerprint: SYNTHETIC_REMEDIATION_KEY,
      reason: plan.reason,
    });
    console.log(JSON.stringify(dry));
    return dry;
  }
  if (plan.action === 'flake') {
    console.log(
      `::notice::synthetic flake (${plan.reason}); not filed. Flake count feeds remediation:flaky-test-filing through the ratchet.`
    );
    console.log(JSON.stringify({ ok: true, action: 'flake', ...plan }));
    return { ok: true, action: 'flake', ...plan };
  }
  if (plan.action === 'hold') {
    console.log(JSON.stringify({ ok: true, action: 'hold', ...plan }));
    return { ok: true, action: 'hold', ...plan };
  }
  if (plan.action === 'resolve') {
    const result = await withLinearRateLimitRetry(
      () =>
        closeLinearIssueByFingerprint({
          fingerprint: SYNTHETIC_REMEDIATION_KEY,
          labelKey: SYNTHETIC_REMEDIATION_KEY,
          comment:
            'Synthetic monitoring recovered on two consecutive scheduled deep runs.',
          runId: env.GITHUB_RUN_ID,
          fetchImpl,
        }),
      { label: 'synthetic monitoring resolve' }
    );
    if (!result.ok) {
      if (result.reason === 'linear_comments_incomplete') {
        console.warn(
          '::warning title=Synthetic recovery deferred::Linear comment history is incomplete. The recovery issue stays open and the next eligible scheduled run retries resolution.'
        );
        return { ok: true, action: 'defer', reason: result.reason };
      }
      throw new Error(`Synthetic Linear resolve failed: ${result.reason}`);
    }
    return result;
  }
  // Filing and the failed-test evidence comment are one idempotent unit: the
  // upsert dedupes by fingerprint, so a rate-limited comment retries the
  // whole unit instead of red on a bookkeeping delay. A real comment
  // failure after a successful filing stays best-effort (the issue exists);
  // only a rate-limited comment propagates so it can retry or defer.
  const result = await withLinearRateLimitRetry(
    async () => {
      const filed = await fileSyntheticMonitoringLinearIssue({
        failedTests,
        runUrl: env.RUN_URL,
        fetchImpl,
      });
      if (!filed.ok) return filed;
      if (filed.id) {
        const commented = await addLinearIssueComment({
          issueId: filed.id,
          body: `Failed tests (${env.GITHUB_RUN_ID ?? 'unknown'}):\n\n\`\`\`\n${failedTests || 'unknown'}\n\`\`\`\n${env.RUN_URL ?? ''}`,
          fetchImpl,
        });
        if (!commented.ok && isLinearRateLimited(commented)) {
          return { ...commented, issue: filed };
        }
      }
      return filed;
    },
    { label: 'synthetic monitoring intake' }
  );
  if (!result.ok) {
    throw new Error(`Synthetic Linear intake failed: ${result.reason}`);
  }
  return result;
}

async function main() {
  console.log(JSON.stringify(await runSyntheticMonitoringIntake()));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
