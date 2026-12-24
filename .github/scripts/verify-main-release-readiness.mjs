#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  advisoryQueueFailures,
  advisoryReportDecision,
  hasExactSuccessfulMergeGroupProof,
  isExactQueueRun,
  isSuccessfulPrReady,
} from './merge-group-proof.mjs';

const SHA_PATTERN = /^[0-9a-f]{40}$/;
const RESOLVE_MAIN_SCRIPT = fileURLToPath(
  new URL('./resolve-main-sha.sh', import.meta.url)
);
// The Actions GITHUB_TOKEN lasts the hosted job (max 6 hours), not the
// one-hour lifetime of a separately minted App installation token. A primary
// installation window resets within 60 minutes. Waiting that reset and
// retrying still authenticates, and the retry is what proves PR Ready.
// Five extra minutes cover the +1s slack and clock skew. gh-api-hold.sh
// uses the same 65-minute cap.
export const PRIMARY_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
export const MAX_REST_HOLD_MS = PRIMARY_RATE_LIMIT_WINDOW_MS + 5 * 60 * 1000;
// Seventy-five minutes covers the full window plus checkout and the retry.
export const PROVENANCE_JOB_TIMEOUT_MINUTES = 75;
export const PROVENANCE_JOB_MARGIN_MS = 5 * 60 * 1000;
export const DEFAULT_REST_BUDGET_MS = MAX_REST_HOLD_MS;
const REST_ATTEMPTS = 4;

/**
 * A rate-limit response whose reset does not fit the hold. This is not proof
 * and not a successful empty body.
 */
export class GitHubRestBudgetExhausted extends Error {
  /**
   * @param {string} path
   * @param {number} status
   * @param {number | null} [retryAtMs]
   */
  constructor(path, status, retryAtMs = null) {
    super(
      `GitHub API ${path} returned HTTP ${status}: outside the rate-limit budget`
    );
    this.name = 'GitHubRestBudgetExhausted';
    this.path = path;
    this.status = status;
    this.retryAtMs = retryAtMs;
  }
}

/**
 * Wait budget for one provenance pass. The smaller of the requested budget,
 * the installation-token margin, and the job timeout minus teardown margin.
 * @param {number} [requestedMs]
 * @param {{ jobTimeoutMs?: number }} [options]
 */
export function restHoldBudgetMs(
  requestedMs = DEFAULT_REST_BUDGET_MS,
  { jobTimeoutMs = PROVENANCE_JOB_TIMEOUT_MINUTES * 60 * 1000 } = {}
) {
  const requested = Number.isFinite(requestedMs)
    ? requestedMs
    : DEFAULT_REST_BUDGET_MS;
  const jobCap = Math.max(0, jobTimeoutMs - PROVENANCE_JOB_MARGIN_MS);
  return Math.max(0, Math.min(requested, MAX_REST_HOLD_MS, jobCap));
}

function headerNumber(headers, name) {
  if (!headers) return null;
  const value =
    typeof headers.get === 'function' ? headers.get(name) : headers[name];
  return value != null && /^[0-9]+$/.test(String(value).trim())
    ? Number(value)
    : null;
}

/**
 * Hold a remaining REST read until x-ratelimit-reset (or retry-after) when
 * that instant is inside the budget. Anything else fails closed. A rate-limit
 * response never becomes a successful empty body.
 * @param {{
 *   status?: number,
 *   headers?: { get?: (name: string) => string | null },
 *   bodyText?: string,
 *   nowMs: number,
 *   deadlineMs: number,
 * }} input
 * @returns {{ action: 'wait' | 'fail', waitMs?: number, reason?: string, retryAtMs?: number }}
 */
export function planGitHubRestHold({
  status = 0,
  headers = null,
  bodyText = '',
  nowMs,
  deadlineMs,
}) {
  const remaining = headerNumber(headers, 'x-ratelimit-remaining');
  const reset = headerNumber(headers, 'x-ratelimit-reset');
  const retryAfter = headerNumber(headers, 'retry-after');
  const text = String(bodyText ?? '');
  const rateLimited =
    remaining === 0 ||
    status === 429 ||
    /\bAPI rate limit (?:already )?exceeded\b/i.test(text) ||
    /\bsecondary rate limit\b/i.test(text);
  if (!rateLimited) return { action: 'fail' };
  const bounds = [];
  if (reset !== null) bounds.push(reset * 1000);
  if (retryAfter !== null) bounds.push(nowMs + retryAfter * 1000);
  if (bounds.length === 0) {
    return { action: 'fail', reason: 'missing x-ratelimit-reset' };
  }
  const retryAtMs = Math.max(nowMs, ...bounds) + 1000;
  if (retryAtMs > deadlineMs) {
    return {
      action: 'fail',
      reason: 'outside the rate-limit budget',
      retryAtMs,
    };
  }
  return { action: 'wait', waitMs: Math.max(0, retryAtMs - nowMs) };
}

// Queue proof rules live in merge-group-proof.mjs; these exports stay for callers.
export {
  hasExactSuccessfulMergeGroupProof,
  MERGE_SUITE_SCOPE_FULL,
  MERGE_SUITE_SCOPE_ORDINARY,
  mergeSuiteScopeJobName,
  resolveMergeSuiteScope,
} from './merge-group-proof.mjs';

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

/** @returns {Promise<any>} */
async function githubApi(
  path,
  {
    token,
    apiUrl,
    fetchImpl = fetch,
    now = Date.now,
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
    deadlineMs,
  }
) {
  for (let attempt = 0; attempt < REST_ATTEMPTS; attempt += 1) {
    const response = await fetchImpl(`${apiUrl}${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'jovie-main-queue-provenance',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (response.ok) return response.json();
    let bodyText = '';
    if (typeof response.text === 'function') {
      bodyText = await response.text().catch(() => '');
    }
    const decision = planGitHubRestHold({
      status: response.status,
      headers: response.headers,
      bodyText,
      nowMs: now(),
      deadlineMs,
    });
    const rateLimited =
      decision.action === 'wait' ||
      decision.reason === 'outside the rate-limit budget';
    if (decision.action === 'wait' && attempt < REST_ATTEMPTS - 1) {
      console.error(
        `::warning::Holding ${Math.ceil((decision.waitMs ?? 0) / 1000)}s for the GitHub rate limit reset before retrying ${path}.`
      );
      await sleep(decision.waitMs ?? 0);
      continue;
    }
    if (rateLimited) {
      throw new GitHubRestBudgetExhausted(
        path,
        response.status,
        decision.retryAtMs ?? null
      );
    }
    const reason = decision.reason ? `: ${decision.reason}` : '';
    throw new Error(
      `GitHub API ${path} returned HTTP ${response.status}${reason}`
    );
  }
}

function runProcess(command, args, env) {
  return new Promise(resolve => {
    const child = spawn(command, args, {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out = [];
    const err = [];
    child.stdout.on('data', chunk => out.push(chunk));
    child.stderr.on('data', chunk => err.push(chunk));
    child.on('error', error =>
      resolve({ code: 127, stdout: '', stderr: String(error) })
    );
    child.on('close', code =>
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
      })
    );
  });
}

/**
 * Current refs/heads/main via .github/scripts/resolve-main-sha.sh (git
 * ls-remote, then one REST read that holds until x-ratelimit-reset inside
 * its budget). A failure throws. This never invents a SHA.
 * @param {{
 *   repository?: string,
 *   token?: string,
 *   env?: NodeJS.ProcessEnv,
 *   scriptPath?: string,
 *   spawnImpl?: (
 *     command: string,
 *     args: string[],
 *     env: NodeJS.ProcessEnv,
 *   ) => Promise<{ code: number, stdout: string, stderr: string }>,
 * }} [options]
 */
export async function resolveMainSha({
  repository,
  token = '',
  env = process.env,
  scriptPath = RESOLVE_MAIN_SCRIPT,
  spawnImpl = runProcess,
} = {}) {
  if (!/^[^/\s]+\/[^/\s]+$/.test(String(repository ?? ''))) {
    throw new Error('repository must be owner/name');
  }
  const outcome = await spawnImpl('bash', [scriptPath, repository], {
    ...env,
    GH_TOKEN: token || env.GH_TOKEN || env.GITHUB_TOKEN || '',
    GITHUB_TOKEN: token || env.GITHUB_TOKEN || env.GH_TOKEN || '',
  });
  const sha = String(outcome.stdout ?? '').trim();
  if (outcome.code === 0 && SHA_PATTERN.test(sha)) return sha;
  const detail = String(outcome.stderr ?? '').trim();
  throw new Error(
    detail ||
      `Could not resolve refs/heads/main for ${repository} via git ls-remote.`
  );
}

export async function findExactQueueProof({
  repository,
  sha,
  token,
  apiUrl,
  fetchImpl = fetch,
  now = Date.now,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  budgetMs = DEFAULT_REST_BUDGET_MS,
  jobTimeoutMs = PROVENANCE_JOB_TIMEOUT_MINUTES * 60 * 1000,
}) {
  const deadlineMs = now() + restHoldBudgetMs(budgetMs, { jobTimeoutMs });
  const rest = { token, apiUrl, fetchImpl, now, sleep, deadlineMs };
  const query = new URLSearchParams({
    event: 'merge_group',
    head_sha: sha,
    per_page: '100',
  });
  const runsPath = `/repos/${repository}/actions`;
  let prReadyRunId = null;
  // Re-read unsettled evidence once. Keep direct pushes and the common
  // authoritative proof path free of a polling delay.
  for (let read = 0; read < 2; read += 1) {
    const payload = await githubApi(
      `${runsPath}/workflows/ci.yml/runs?${query}`,
      rest
    );
    const exactRuns = payload.workflow_runs.filter(run =>
      isExactQueueRun(run, sha)
    );
    for (const run of exactRuns) {
      const runPath = `${runsPath}/runs/${run.id}`;
      const jobs = await readAttemptJobs(runPath, run, sha, rest);
      if (jobs.some(isSuccessfulPrReady)) prReadyRunId = run.id;
      if (
        !hasExactSuccessfulMergeGroupProof({
          sha,
          runs: [run],
          jobsByRun: new Map([[run.id, jobs]]),
        })
      )
        continue;

      // An attempt-specific jobs list can stay green after a rerun starts.
      // Recheck the current run after collecting all pages.
      const latest = await githubApi(runPath, rest);
      if (
        latest.id !== run.id ||
        latest.run_attempt !== run.run_attempt ||
        !isExactQueueRun(latest, sha)
      )
        continue;
      const advisoryFailures = advisoryQueueFailures(jobs);
      return {
        proven: true,
        runId: run.id,
        runAttempt: run.run_attempt,
        advisoryReport: advisoryReportDecision(jobs),
        ...(advisoryFailures.length ? { advisoryFailures } : {}),
      };
    }
    if (read > 0 || exactRuns.length === 0 || now() + 2000 > deadlineMs) break;
    prReadyRunId = null;
    await sleep(2000);
  }
  return { proven: false, runId: prReadyRunId, runAttempt: null };
}

async function readAttemptJobs(runPath, run, sha, rest) {
  const jobs = [];
  const ids = new Set();
  let total;
  for (let page = 1; page <= 10; page += 1) {
    const { jobs: batch, total_count: count } = await githubApi(
      `${runPath}/attempts/${run.run_attempt}/jobs?per_page=100&page=${page}`,
      rest
    );
    if (
      !Number.isSafeInteger(count) ||
      count < 0 ||
      (total !== undefined && total !== count) ||
      !Array.isArray(batch)
    )
      return [];
    total = count;
    for (const job of batch) {
      if (
        !Number.isSafeInteger(job?.id) ||
        ids.has(job.id) ||
        job.run_id !== run.id ||
        job.run_attempt !== run.run_attempt ||
        job.head_sha !== sha ||
        typeof job.name !== 'string'
      )
        return [];
      ids.add(job.id);
      jobs.push(job);
    }
    if (jobs.length === total) return jobs;
    if (jobs.length > total || batch.length < 100) return [];
  }
  return [];
}

function writeOutput(values, outputPath = process.env.GITHUB_OUTPUT) {
  if (!outputPath) return;
  appendFileSync(
    outputPath,
    `${Object.entries(values)
      .map(([key, value]) => `${key}=${value}`)
      .join('\n')}\n`
  );
}

function writeSummary(lines) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) appendFileSync(summaryPath, `${lines.join('\n')}\n`);
}

/**
 * One-shot exact-SHA provenance check. This never polls the current run.
 * Main is resolved over git ls-remote. Superseded SHAs are neutral. A
 * rate-limit response holds until x-ratelimit-reset when that instant is
 * inside this job. A full primary window fits, and the retry must still
 * find an exact PR Ready job. Past the cap the result is rate_limit_hold
 * with queueProven false. That is not proof. Every other REST error fails
 * closed.
 * @returns {Promise<{
 *   isCurrent: boolean,
 *   queueProven: boolean,
 *   proofRunId: number | null,
 *   proofRunAttempt?: number,
 *   currentMainSha: string,
 *   disposition: string,
 *   advisoryFailures?: string[],
 *   advisoryReport?: 'skip' | 'failure' | 'success',
 *   detail?: string,
 * }>}
 */
export async function checkMainQueueProvenance({
  repository,
  sha,
  token,
  apiUrl = 'https://api.github.com',
  fetchImpl = fetch,
  resolveMain = resolveMainSha,
  now = Date.now,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  budgetMs = DEFAULT_REST_BUDGET_MS,
  jobTimeoutMs = PROVENANCE_JOB_TIMEOUT_MINUTES * 60 * 1000,
}) {
  if (!SHA_PATTERN.test(sha)) throw new Error('sha must be a full SHA');

  const normalizedApiUrl = apiUrl.replace(/\/$/, '');
  const currentMainSha = await resolveMain({ repository, token });
  if (!SHA_PATTERN.test(currentMainSha)) {
    throw new Error('git ls-remote returned an invalid main HEAD SHA');
  }

  if (currentMainSha !== sha) {
    return {
      isCurrent: false,
      queueProven: false,
      proofRunId: null,
      currentMainSha,
      disposition: 'superseded',
    };
  }

  try {
    const proof = await findExactQueueProof({
      repository,
      sha,
      token,
      apiUrl: normalizedApiUrl,
      fetchImpl,
      now,
      sleep,
      budgetMs,
      jobTimeoutMs,
    });
    return {
      isCurrent: true,
      queueProven: proof.proven,
      proofRunId: proof.runId,
      ...(proof.runAttempt ? { proofRunAttempt: proof.runAttempt } : {}),
      ...(proof.advisoryReport ? { advisoryReport: proof.advisoryReport } : {}),
      ...(proof.advisoryFailures && {
        advisoryFailures: proof.advisoryFailures,
      }),
      currentMainSha,
      disposition: proof.proven ? 'proven' : 'unproven',
    };
  } catch (error) {
    if (!(error instanceof GitHubRestBudgetExhausted)) throw error;
    return {
      isCurrent: true,
      queueProven: false,
      proofRunId: null,
      currentMainSha,
      disposition: 'rate_limit_hold',
      detail: error.message,
    };
  }
}

/**
 * @param {{
 *   disposition?: string,
 *   isCurrent: boolean,
 *   queueProven: boolean,
 *   proofRunId: number | null,
 *   proofRunAttempt?: number,
 *   currentMainSha: string,
 * }} result
 * @param {string} sha
 */
export function describeProvenance(result, sha) {
  if (result.disposition === 'rate_limit_hold') {
    return {
      level: 'warning',
      line: `::warning::rate-limit-hold: installation REST budget exhausted reading merge-group jobs for ${sha}. queue_proven stays false. This is not proof and not a pass. The fail-closed fallback contract runs.`,
    };
  }
  if (!result.isCurrent) {
    return {
      level: 'info',
      line: `Main run ${sha} was superseded by ${result.currentMainSha}; release is neutral.`,
    };
  }
  if (result.queueProven) {
    return {
      level: 'info',
      line: `Exact merge-group provenance found for ${sha} (run ${result.proofRunId}, attempt ${result.proofRunAttempt}; suite scope full_web_units).`,
    };
  }
  return {
    level: 'info',
    line: `No exact merge-group proof for ${sha}; the current run must execute the fail-closed fallback contract.`,
  };
}

export async function runMainQueueProvenance() {
  const repository = requiredEnv('GITHUB_REPOSITORY');
  const sha = requiredEnv('GITHUB_SHA');
  const token = requiredEnv('GITHUB_TOKEN');
  const apiUrl = process.env.GITHUB_API_URL || 'https://api.github.com';

  const result = await checkMainQueueProvenance({
    repository,
    sha,
    token,
    apiUrl,
  });
  writeOutput({
    is_current: String(result.isCurrent),
    queue_proven: String(result.queueProven),
    proof_run_id: result.proofRunId ?? '',
    proof_run_attempt: result.proofRunAttempt ?? '',
    current_main_sha: result.currentMainSha,
    provenance_disposition: result.disposition ?? '',
    advisory_failures: JSON.stringify(result.advisoryFailures ?? []),
    advisory_report: result.advisoryReport ?? 'skip',
  });
  writeSummary([
    '### Main queue provenance',
    '',
    `- Run SHA: \`${sha}\``,
    `- Current main SHA: \`${result.currentMainSha}\``,
    `- Current: \`${result.isCurrent}\``,
    `- Exact successful merge-group PR Ready proof: \`${result.queueProven}\``,
    `- Proof run: \`${result.proofRunId ?? 'none'}\``,
    `- Disposition: \`${result.disposition ?? ''}\``,
    `- Advisory queue jobs that failed: ${(result.advisoryFailures ?? []).join(', ') || 'none'}`,
  ]);

  const described = describeProvenance(result, sha);
  if (described.level === 'warning') console.error(described.line);
  else console.log(described.line);
  for (const name of result.advisoryFailures ?? []) {
    console.error(
      `::warning::Advisory queue job "${name}" failed for ${sha}. Staging still ships and production still admits the sealed aggregate; the lane stays red until repaired.`
    );
  }
  return result;
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  runMainQueueProvenance().catch(error => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Main queue provenance failed: ${message}`);
    process.exitCode = 1;
  });
}
