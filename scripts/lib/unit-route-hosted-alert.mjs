#!/usr/bin/env node
// api-budget: github-actions-token 40/hr - one REST run list plus one GraphQL route query per completed merge-group CI run (~20/hr peak).
// api-budget: linear-requests 60/hr - only while the hosted streak holds: issue lookup, comment list and at most one comment per merge-group run.
/**
 * Hosted-route alert for merge-group unit routing (JOV-17653).
 * Runs after each merge-group CI run completes (unit-route-hosted-alert.yml).
 * Reads the route notice of every merge-group CI run in the last hour
 * (one REST list plus one GraphQL query) and opens or refreshes one
 * deduplicated Linear issue when every evidenced run stayed hosted while the
 * queue was active. Observe-only: never changes routing.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ALERT_FINGERPRINT =
  '[Unit Runner Route] Merge-group unit tests stayed hosted for 60 minutes';
export const ALERT_REMEDIATION_KEY = 'unit-runner-route-hosted';
export const WINDOW_MINUTES = 60;
export const MIN_ACTIVE_RUNS = 3;
export const MIN_ACTIVE_SPAN_MINUTES = 45;
export const MAX_RUNS = 40;
const ROUTE_CHECK_NAME = 'Unit Runner Route';
const ROUTE_NOTICE = /^Unit runner route: (\S+)/;
const GITHUB_ACTIONS_APP_ID = 15368;
const SHA = /^[0-9a-f]{40}$/;

const scriptDir = dirname(fileURLToPath(import.meta.url));

/** Parse the route label from the route job's notice annotation. */
export function routeFromAnnotations(messages, policy) {
  for (const message of messages ?? []) {
    const match = ROUTE_NOTICE.exec(String(message ?? ''));
    if (!match) continue;
    if (match[1] === policy.fixedRunnerLabel) return 'fixed';
    if (match[1] === policy.hostedRunnerLabel) return 'hosted';
    return 'unknown';
  }
  return 'unknown';
}

/**
 * Decide whether the hosted streak covers the whole window.
 * runs: [{ id, createdAt, route }] with route fixed|hosted|unknown.
 */
export function evaluateHostedStreak({ runs, now }) {
  const windowStart = now - WINDOW_MINUTES * 60_000;
  const inWindow = runs.filter(run => {
    const created = Date.parse(run.createdAt);
    return Number.isFinite(created) && created >= windowStart && created <= now;
  });
  if (inWindow.length === 0) {
    return {
      alert: false,
      active: false,
      fixed: 0,
      hosted: 0,
      unknown: 0,
      total: 0,
      evidence: 'no merge-group CI runs in the last hour',
    };
  }
  const created = inWindow.map(run => Date.parse(run.createdAt));
  const spanMinutes = (Math.max(...created) - Math.min(...created)) / 60_000;
  const fixed = inWindow.filter(run => run.route === 'fixed').length;
  const hosted = inWindow.filter(run => run.route === 'hosted').length;
  const unknown = inWindow.length - fixed - hosted;
  const active =
    inWindow.length >= MIN_ACTIVE_RUNS &&
    spanMinutes >= MIN_ACTIVE_SPAN_MINUTES;
  const alert = active && fixed === 0 && hosted >= MIN_ACTIVE_RUNS;
  const evidence = `${hosted} of ${inWindow.length} merge-group CI runs in the last ${WINDOW_MINUTES}m routed unit tests to hosted, ${fixed} to Gem, ${unknown} without route evidence (activity span ${Math.round(spanMinutes)}m)`;
  return {
    alert,
    active,
    fixed,
    hosted,
    unknown,
    total: inWindow.length,
    evidence,
  };
}

const API_CLIENT_CLI = resolve(scriptDir, '../../packages/api-client/cli.ts');

function ghJson(args) {
  return JSON.parse(
    execFileSync(
      process.execPath,
      [API_CLIENT_CLI, 'gh', '--priority', 'report', '--', 'api', ...args],
      { encoding: 'utf8', timeout: 20_000, maxBuffer: 16 * 1024 * 1024 }
    )
  );
}

export function routeQuery(runs) {
  const fields = runs
    .map(
      (run, index) => `  c${index}: object(oid: "${run.headSha}") {
    ... on Commit {
      checkSuites(first: 10, filterBy: { appId: ${GITHUB_ACTIONS_APP_ID} }) {
        nodes {
          workflowRun { databaseId }
          checkRuns(first: 3, filterBy: { checkName: "${ROUTE_CHECK_NAME}" }) {
            nodes { annotations(first: 10) { nodes { message } } }
          }
        }
      }
    }
  }`
    )
    .join('\n');
  return `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
${fields}
  }
}`;
}

export function routesFromGraphql(data, runs, policy) {
  const repository = data?.data?.repository ?? {};
  return runs.map((run, index) => {
    const suites = repository[`c${index}`]?.checkSuites?.nodes ?? [];
    const suite = suites.find(node => node?.workflowRun?.databaseId === run.id);
    const messages = (suite?.checkRuns?.nodes ?? []).flatMap(checkRun =>
      (checkRun?.annotations?.nodes ?? []).map(node => node?.message)
    );
    return { ...run, route: routeFromAnnotations(messages, policy) };
  });
}

export function collectRuns({ repo, now, read = ghJson }) {
  const since = new Date(now - WINDOW_MINUTES * 60_000).toISOString();
  const listed = read([
    '--method',
    'GET',
    `repos/${repo}/actions/workflows/ci.yml/runs?event=merge_group&created=%3E%3D${since}&per_page=${MAX_RUNS}`,
  ]);
  return (listed.workflow_runs ?? [])
    .filter(run => Number.isSafeInteger(run.id) && SHA.test(run.head_sha ?? ''))
    .map(run => ({
      id: run.id,
      headSha: run.head_sha,
      createdAt: run.created_at,
    }));
}

export function resolveRoutes({ repo, runs, policy, read = ghJson }) {
  if (runs.length === 0) return [];
  const [owner, name] = repo.split('/');
  const data = read([
    'graphql',
    '-f',
    `query=${routeQuery(runs)}`,
    '-f',
    `owner=${owner}`,
    '-f',
    `name=${name}`,
  ]);
  return routesFromGraphql(data, runs, policy);
}

export function alertDescription({ evidence, runUrl, hourBucket }) {
  return [
    'Every merge-group CI run in the last hour routed `ci-unit-tests` to GitHub-hosted runners while the queue was active, so Gem took none of the unit work (JOV-17653).',
    '',
    `Evidence: ${evidence}.`,
    `Latest run: ${runUrl}`,
    '',
    'Check the Unit Runner Route notice in that run: an exact merge_group heartbeat (runner-heartbeat.yml) that stayed pending means the Gem pool is busy or offline; "missing warm-canary heartbeat receipt(s)" means the jovie-eph-* autoscaler pool is down (.github/runner-image/README.md).',
    '',
    `Observation: unit-route-hosted:${hourBucket}`,
  ].join('\n');
}

async function main() {
  const repo = process.env.GH_REPO ?? '';
  const triggerRunId = Number(process.env.TRIGGER_RUN_ID);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !Number.isSafeInteger(triggerRunId)) {
    console.log(
      '::warning::Hosted-route alert skipped: run identity is malformed.'
    );
    return;
  }
  const policy = JSON.parse(
    readFileSync(resolve(scriptDir, 'unit-runner-route-policy.json'), 'utf8')
  );
  const now = Date.now();
  const runs = resolveRoutes({
    repo,
    runs: collectRuns({ repo, now }),
    policy,
  });
  const result = evaluateHostedStreak({ runs, now });
  console.log(`Hosted-route alert: ${result.evidence}`);
  if (!result.alert) return;
  console.log(
    `::warning::Unit route stayed hosted for every merge group in the last ${WINDOW_MINUTES}m: ${result.evidence}`
  );

  const {
    logRemediationDryRun,
    remediationTriggersEnabled,
    upsertLinearIssueByTitleFingerprint,
  } = await import('./linear-issue-intake.mjs');
  const runUrl = `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${repo}/actions/runs/${triggerRunId}`;
  const hourBucket = new Date(now).toISOString().slice(0, 13);
  const plan = {
    fingerprint: ALERT_FINGERPRINT,
    title: ALERT_FINGERPRINT,
    description: alertDescription({
      evidence: result.evidence,
      runUrl,
      hourBucket,
    }),
    priority: 2,
    labelKey: ALERT_REMEDIATION_KEY,
    preserveExisting: true,
    evidenceMarker: `unit-route-hosted:${hourBucket}`,
  };
  if (!remediationTriggersEnabled()) {
    logRemediationDryRun(plan);
    return;
  }
  const filed = await upsertLinearIssueByTitleFingerprint(plan);
  if (!filed.ok) {
    console.log(
      `::warning::Hosted-route alert could not reach Linear: ${filed.reason}`
    );
    return;
  }
  console.log(
    `Hosted-route alert ${filed.action ?? 'filed'}: ${filed.identifier ?? ''} ${filed.url ?? ''}`
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch(error => {
    console.log(
      `::warning::Hosted-route alert failed: ${error?.message ?? error}`
    );
  });
}
