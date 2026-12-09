#!/usr/bin/env node
/**
 * Secretless warm-canary gate for merge-group unit runner routing.
 * Each named service must appear as runner_name on a successful heartbeat job
 * within the policy freshness window. Fail closed to hosted capacity.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const defaultPolicyPath = resolve(scriptDir, 'unit-runner-route-policy.json');

export function loadPolicy(
  path = process.env.UNIT_RUNNER_ROUTE_POLICY_PATH ?? defaultPolicyPath
) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function ghApiJson(endpoint, { ghCommand = 'gh', timeoutSeconds = 10 } = {}) {
  const out = execFileSync(ghCommand, ['api', '--method', 'GET', endpoint], {
    encoding: 'utf8',
    timeout: timeoutSeconds * 1000,
  });
  return JSON.parse(out);
}

export function evaluateWarmCanaryGate(options = {}) {
  const policy = options.policy ?? loadPolicy(options.policyPath);
  const repo = options.repo ?? process.env.GH_REPO;
  if (!repo) {
    return {
      warm_gate: 'closed',
      evidence: 'GH_REPO is required',
      missing_services: (policy.namedWarmCanaryServices ?? []).join(','),
    };
  }

  const fixture = options.fixture ?? process.env.UNIT_RUNNER_GATE_FIXTURE_JSON;
  if (fixture) {
    const parsed = typeof fixture === 'string' ? JSON.parse(fixture) : fixture;
    return {
      warm_gate: parsed.warm_gate ?? 'closed',
      evidence: parsed.evidence ?? 'fixture',
      missing_services: parsed.missing_services ?? '',
    };
  }

  const requiredCount = Number(
    policy.requiredDistinctWarmCanaryRunners ??
      (policy.namedWarmCanaryServices ?? []).length
  );
  const namePattern = new RegExp(
    policy.warmCanaryRunnerNamePattern ?? '^jovie-eph-'
  );
  const maxAge = Number(policy.warmCanaryReceiptMaxAgeSeconds ?? 3600);
  const workflow = policy.heartbeatWorkflow ?? 'runner-heartbeat.yml';
  const jobName = policy.heartbeatJobName ?? 'Self-hosted runner heartbeat';
  const ghCommand = options.ghCommand ?? 'gh';

  const seen = new Map();
  const now = Date.now();

  try {
    const runs = ghApiJson(
      `repos/${repo}/actions/workflows/${workflow}/runs?branch=main&status=completed&per_page=30`,
      { ghCommand }
    );
    for (const run of runs.workflow_runs ?? []) {
      if (run.conclusion !== 'success') continue;
      const updatedAt = Date.parse(
        String(run.updated_at).replace('Z', '+00:00')
      );
      if (Number.isNaN(updatedAt) || (now - updatedAt) / 1000 > maxAge)
        continue;
      const jobsPayload = ghApiJson(
        `repos/${repo}/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`,
        { ghCommand }
      );
      for (const job of jobsPayload.jobs ?? []) {
        if (job.name !== jobName || job.conclusion !== 'success') continue;
        const runnerName = job.runner_name ?? '';
        if (namePattern.test(runnerName)) {
          seen.set(runnerName, run.updated_at);
        }
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      warm_gate: 'closed',
      evidence: `warm-canary API unavailable: ${message}`,
      missing_services: String(requiredCount),
    };
  }

  if (seen.size >= requiredCount) {
    return {
      warm_gate: 'open',
      evidence: `all ${requiredCount} named warm-canary heartbeat receipts present`,
      missing_services: '',
    };
  }
  const missing = Math.max(0, requiredCount - seen.size);
  return {
    warm_gate: 'closed',
    evidence: `missing ${missing} warm-canary heartbeat receipt(s); observed ${seen.size} of ${requiredCount}`,
    missing_services: String(missing),
  };
}

function writeGithubOutput(outputs) {
  for (const [key, value] of Object.entries(outputs)) {
    const line = `${key}=${value}`;
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);
    } else {
      console.log(line);
    }
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    writeGithubOutput(evaluateWarmCanaryGate());
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeGithubOutput({
      warm_gate: 'closed',
      evidence: `warm-canary gate failed: ${message}`,
      missing_services: '',
    });
  }
}
