#!/usr/bin/env node
/**
 * Security PR lane (JOV-17523).
 *
 *   node scripts/security-pr-lane.mjs classify   label one PR from its event
 *   node scripts/security-pr-lane.mjs sla        fail when a high/critical
 *                                                security PR sat green > 1h
 *
 * classify: reads the pull_request_target payload (never PR code), matches
 * Dependabot alerts (ALERTS_TOKEN, vulnerability-alerts: read) and writes
 * security-fast-track plus security-severity:<level> with GH_TOKEN. It prints
 * `jump=true` to GITHUB_OUTPUT when the PR is high/critical and its labels
 * changed, so the workflow wakes Green Enroll for that PR: labels written
 * with GITHUB_TOKEN emit no labeled event.
 *
 * sla: one GraphQL read of every open security-fast-track PR. A quota denial
 * defers (exit 0 with a warning) instead of inventing a verdict.
 *
 * api-budget: github-actions-token 30/hr - classify spends at most 3 REST calls per opened security PR (alerts read uses the Jovie Bot App, up to 5 pages); sla spends one GraphQL read per stall-guard tick (12/hr)
 * All calls go through packages/api-client (shared ledger, retries, breaker).
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { ApiError } from '../packages/api-client/client.ts';
import { createGitHubClient } from '../packages/api-client/github.ts';
// A real import, not a runtime read, so sparse-checkout closures include it.
import admissionHoldLabels from './lib/admission-hold-labels.json' with {
  type: 'json',
};
import {
  classifySecurityPr,
  JUMP_SEVERITIES,
  planLabelChanges,
  SECURITY_FAST_TRACK_LABEL,
  SECURITY_GREEN_TO_MERGE_BUDGET_S,
  securityFastTrackBreaches,
} from './lib/security-fast-track.mjs';

const ALERT_PAGE_LIMIT = 5;
const CALL = { timeoutMs: 10_000, maxAttempts: 2, maxWaitMs: 5_000 };

/**
 * @typedef {{
 *   rest: (method: string, path: string, body?: unknown, options?: object) =>
 *     Promise<{ status: number; text?: string; json: () => any }>;
 *   graphql: (query: string, variables?: Record<string, unknown>, options?: object) => Promise<any>;
 * }} GitHub
 */

/** @param {GitHub} github */
async function call(github, method, path, body, priority) {
  const response = await github.rest(method, path, body, { ...CALL, priority });
  if (response.status >= 400) {
    throw new Error(`${method} ${path} -> HTTP ${response.status}`);
  }
  return response;
}

function isQuota(error) {
  return (
    error instanceof ApiError &&
    (error.failure === 'primary' ||
      error.failure === 'secondary' ||
      error.kind === 'budget')
  );
}

function output(env, key, value) {
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${key}=${value}\n`);
}

function summary(env, text) {
  if (env.GITHUB_STEP_SUMMARY)
    appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

/** @param {GitHub} alertsClient */
async function readOpenAlerts(alertsClient, repo) {
  const alerts = [];
  for (let page = 1; page <= ALERT_PAGE_LIMIT; page += 1) {
    const response = await call(
      alertsClient,
      'GET',
      `/repos/${repo}/dependabot/alerts?state=open&per_page=100&page=${page}`,
      undefined,
      'merge'
    );
    const rows = response.json() ?? [];
    alerts.push(...rows);
    if (rows.length < 100) break;
  }
  return alerts;
}

/**
 * @param {{ env?: NodeJS.ProcessEnv; github?: GitHub; alertsClient?: GitHub | null; log?: Pick<Console, 'log' | 'warn' | 'error'> }} [options]
 */
export async function classify({
  env = process.env,
  github = createGitHubClient({
    token: env.GH_TOKEN || env.GITHUB_TOKEN || '',
  }),
  alertsClient = env.ALERTS_TOKEN
    ? createGitHubClient({ token: env.ALERTS_TOKEN })
    : null,
  log = console,
} = {}) {
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const pr = event.pull_request;
  const repo = env.GITHUB_REPOSITORY;
  if (!pr || !repo)
    throw new Error('pull_request event and GITHUB_REPOSITORY required');
  if (pr.state !== 'open' || pr.head?.repo?.full_name !== repo) {
    log.log(`#${pr.number}: skipped (closed or cross-repository)`);
    return { skipped: true };
  }
  let alerts = [];
  const first = classifySecurityPr(pr);
  if (!first.inLane) {
    log.log(`#${pr.number}: not a security PR`);
    return { classification: first };
  }
  if (alertsClient) {
    try {
      alerts = await readOpenAlerts(alertsClient, repo);
    } catch (error) {
      log.warn(
        `::warning title=Security PR Lane::Dependabot alerts unreadable (${error.message}); classifying from labels and source only`
      );
    }
  } else {
    log.warn(
      '::warning title=Security PR Lane::ALERTS_TOKEN missing; classifying from labels and source only'
    );
  }
  const classification = classifySecurityPr(pr, { alerts });
  const { add, remove } = planLabelChanges(pr, classification);
  if (add.length) {
    await call(
      github,
      'POST',
      `/repos/${repo}/issues/${pr.number}/labels`,
      { labels: add },
      'merge'
    );
  }
  for (const name of remove) {
    await call(
      github,
      'DELETE',
      `/repos/${repo}/issues/${pr.number}/labels/${encodeURIComponent(name)}`,
      undefined,
      'merge'
    );
  }
  const jump =
    JUMP_SEVERITIES.includes(classification.severity) &&
    (add.length > 0 || remove.length > 0);
  output(env, 'severity', classification.severity);
  output(env, 'jump', String(jump));
  const line = `#${pr.number}: source=${classification.source} severity=${classification.severity} basis=${classification.basis} add=[${add}] remove=[${remove}] jump=${jump}`;
  log.log(line);
  summary(env, line);
  return { classification, add, remove, jump };
}

const SLA_QUERY = `query($q:String!){
  search(type:ISSUE, query:$q, first:50){
    nodes{ ... on PullRequest {
      number title isDraft headRefName mergeStateStatus isInMergeQueue
      labels(first:50){nodes{name}}
      commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){nodes{
        __typename
        ... on CheckRun { status conclusion completedAt }
        ... on StatusContext { state createdAt }
      }}}}}}
    }}
  }
}`;

export function toSlaPr(node) {
  return {
    number: node.number,
    title: node.title,
    isDraft: node.isDraft,
    headRefName: node.headRefName,
    mergeStateStatus: node.mergeStateStatus,
    isInMergeQueue: node.isInMergeQueue,
    labels: node.labels,
    contexts:
      node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.contexts?.nodes ??
      [],
  };
}

/**
 * @param {{ env?: NodeJS.ProcessEnv; github?: GitHub; log?: Pick<Console, 'log' | 'warn' | 'error'>; nowMs?: number }} [options]
 */
export async function sla({
  env = process.env,
  github = createGitHubClient({
    token: env.GH_TOKEN || env.GITHUB_TOKEN || '',
  }),
  log = console,
  nowMs = Date.now(),
} = {}) {
  const repo = env.GITHUB_REPOSITORY;
  const holdLabels = admissionHoldLabels.stopHoldLabels;
  let nodes;
  try {
    const data = await github.graphql(
      SLA_QUERY,
      { q: `repo:${repo} is:pr is:open label:${SECURITY_FAST_TRACK_LABEL}` },
      { ...CALL, priority: 'report' }
    );
    nodes = data.search.nodes;
  } catch (error) {
    if (isQuota(error)) {
      log.warn(
        `::warning title=Security fast-track SLA::github-quota-deferred ${error.message}`
      );
      return { deferred: true, breaches: [] };
    }
    throw error;
  }
  const { rows, breaches } = securityFastTrackBreaches(nodes.map(toSlaPr), {
    nowMs,
    holdLabels,
  });
  summary(
    env,
    `| PR | severity | status | waited (min) |\n| --- | --- | --- | --- |`
  );
  for (const row of rows) {
    summary(
      env,
      `| #${row.number} | ${row.severity} | ${row.status} | ${row.waitedS === undefined ? '' : Math.round(row.waitedS / 60)} |`
    );
  }
  log.log(JSON.stringify({ budgetS: SECURITY_GREEN_TO_MERGE_BUDGET_S, rows }));
  for (const row of breaches) {
    log.error(
      `::error title=Security fast-track SLA::#${row.number} (${row.severity}) has been green for ${Math.round(row.waitedS / 60)} min without merging (budget ${SECURITY_GREEN_TO_MERGE_BUDGET_S / 60} min${row.draft ? ', still draft' : ''}${row.queued ? ', in merge queue' : ', not queued'})`
    );
  }
  output(env, 'breaches', breaches.map(row => `#${row.number}`).join(' '));
  return { rows, breaches };
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const [mode] = argv;
  if (mode === 'classify') {
    await classify({ env });
    return 0;
  }
  if (mode === 'sla') {
    const { breaches } = await sla({ env });
    return breaches.length ? 1 : 0;
  }
  throw new Error('usage: security-pr-lane.mjs classify|sla');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then(
    code => {
      process.exitCode = code;
    },
    error => {
      process.stderr.write(
        `security-pr-lane: ${error instanceof Error ? error.message : String(error)}\n`
      );
      process.exitCode = 1;
    }
  );
}
