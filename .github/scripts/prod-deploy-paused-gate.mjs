#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { syntheticDeploymentPausedObservation } from './prod-deploy-paused-observation.mjs';

export const GATE_SCHEMA = 'jovie-prod-deploy-paused-gate/v1';
export const PROD_MONITOR_HOSTS = Object.freeze(['jov.ie', 'summer.jov.ie']);

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_POLICY_PATH = resolve(
  REPO_ROOT,
  'ops/registry/vercel-projects.json'
);

/** Hostnames whose production HTTP probes must quiet-list while deploy pause holds. */
export function isProdMonitorHostname(hostname) {
  if (typeof hostname !== 'string' || !hostname) return false;
  return PROD_MONITOR_HOSTS.includes(hostname.toLowerCase());
}

export function isProdMonitorUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl) return false;
  try {
    return isProdMonitorHostname(new URL(rawUrl).hostname);
  } catch {
    return false;
  }
}

export { syntheticDeploymentPausedObservation };

export function isTeamBudgetPauseActive({
  spentUsd,
  budgetUsd,
  pauseEnabled,
} = {}) {
  if (!pauseEnabled) return false;
  const budget = Number(budgetUsd);
  const spent = Number(spentUsd);
  if (!Number.isFinite(budget) || budget <= 0) return false;
  if (!Number.isFinite(spent) || spent < 0) return false;
  return spent >= budget;
}

function truthy(value) {
  return (
    typeof value === 'string' &&
    ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase())
  );
}

function falsy(value) {
  return (
    typeof value === 'string' &&
    ['0', 'false', 'no', 'off'].includes(value.trim().toLowerCase())
  );
}

export function evaluateProdDeployPausedGate({
  now = new Date(),
  repoVariable,
  override,
  spendReport = null,
  policy = null,
} = {}) {
  const sources = [];
  if (override === true || truthy(override)) {
    sources.push('override:true');
    return buildResult({
      paused: true,
      skipProdHttp: true,
      reason: 'operator-override',
      sources,
      now,
    });
  }
  if (override === false || falsy(override)) {
    sources.push('override:false');
    return buildResult({
      paused: false,
      skipProdHttp: false,
      reason: 'operator-override-clear',
      sources,
      now,
    });
  }
  if (truthy(repoVariable)) {
    sources.push('repo-variable:PRODUCTION_DEPLOYMENTS_PAUSED');
    return buildResult({
      paused: true,
      skipProdHttp: true,
      reason: 'repository-variable',
      sources,
      now,
    });
  }

  const pauseEnabled = Boolean(policy?.budget?.pause);
  const budgetUsd =
    Number(spendReport?.budgetUsd) || Number(policy?.budget?.amountUsd) || null;
  const spentUsd = Number(spendReport?.spentUsd);

  if (
    spendReport &&
    isTeamBudgetPauseActive({ spentUsd, budgetUsd, pauseEnabled })
  ) {
    sources.push('vercel-team-budget-exhausted');
    return buildResult({
      paused: true,
      skipProdHttp: true,
      reason: 'team-budget-exhausted',
      sources,
      now,
      budgetUsd,
      spentUsd,
    });
  }

  return buildResult({
    paused: false,
    skipProdHttp: false,
    reason: spendReport
      ? 'budget-headroom-or-pause-disabled'
      : 'no-pause-evidence',
    sources,
    now,
    budgetUsd: Number.isFinite(budgetUsd) ? budgetUsd : null,
    spentUsd: Number.isFinite(spentUsd) ? spentUsd : null,
  });
}

function buildResult({
  paused,
  skipProdHttp,
  reason,
  sources,
  now,
  budgetUsd = null,
  spentUsd = null,
}) {
  return {
    schema: GATE_SCHEMA,
    observedAt: new Date(now).toISOString(),
    paused: Boolean(paused),
    skipProdHttp: Boolean(skipProdHttp),
    reason,
    sources,
    budgetUsd,
    spentUsd,
  };
}

export function loadPolicy(policyPath = DEFAULT_POLICY_PATH) {
  const policy = JSON.parse(readFileSync(policyPath, 'utf8'));
  if (policy.schema !== 'jovie.vercel-projects-policy/v1') {
    throw new Error('invalid vercel projects policy schema');
  }
  return policy;
}

export function readSpendReportFromStdout(stdout) {
  const start = stdout.search(/\{/);
  if (start < 0) throw new Error('spend report stdout is empty');
  const report = JSON.parse(stdout.slice(start));
  if (report.schema !== 'jovie.spend-guard/v1') {
    throw new Error('spend report schema mismatch');
  }
  return report;
}

export function collectPauseEvidence({
  env = process.env,
  policyPath = DEFAULT_POLICY_PATH,
  runSpendGuard = runSpendGuardReadOnly,
} = {}) {
  const policy = loadPolicy(policyPath);
  const repoVariable = env.PRODUCTION_DEPLOYMENTS_PAUSED ?? '';
  const override = env.PROD_DEPLOY_PAUSED_OVERRIDE;
  const fixture = env.PROD_DEPLOY_PAUSED_FIXTURE?.trim();

  if (fixture) {
    const parsed = JSON.parse(fixture);
    return evaluateProdDeployPausedGate({
      ...parsed,
      policy,
    });
  }

  let spendReport = null;
  if (env.PROD_DEPLOY_PAUSED_SPEND_REPORT?.trim()) {
    spendReport = JSON.parse(env.PROD_DEPLOY_PAUSED_SPEND_REPORT);
  } else if (env.VERCEL_READONLY_TOKEN || env.VERCEL_TOKEN) {
    try {
      spendReport = runSpendGuard({
        token: env.VERCEL_READONLY_TOKEN || env.VERCEL_TOKEN,
        scope: env.VERCEL_ORG_ID || env.VERCEL_SCOPE || policy.team,
      });
    } catch {
      spendReport = null;
    }
  }

  return evaluateProdDeployPausedGate({
    repoVariable,
    override,
    spendReport,
    policy,
  });
}

export function runSpendGuardReadOnly({ token, scope }) {
  const stdout = execFileSync(process.execPath, ['scripts/spend-guard.mjs'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: {
      ...process.env,
      VERCEL_TOKEN: token,
      VERCEL_SCOPE: scope,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 120_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  return readSpendReportFromStdout(stdout);
}

export function parseGateJson(raw) {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return null;
  const parsed = JSON.parse(raw);
  if (parsed?.schema !== GATE_SCHEMA) {
    throw new Error('prod deploy paused gate JSON schema mismatch');
  }
  return parsed;
}

export async function runCli({
  env = process.env,
  stdout = process.stdout,
  githubOutput = env.GITHUB_OUTPUT,
} = {}) {
  const result = collectPauseEvidence({ env });
  const serialized = `${JSON.stringify(result)}\n`;
  stdout.write(serialized);
  if (githubOutput) {
    appendFileSync(
      githubOutput,
      [
        `paused=${result.paused}`,
        `skip_prod_http=${result.skipProdHttp}`,
        `gate_reason=${result.reason}`,
      ].join('\n') + '\n',
      'utf8'
    );
  }
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runCli().catch(error => {
    process.stderr.write(
      `prod-deploy-paused-gate: ${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exitCode = 1;
  });
}
