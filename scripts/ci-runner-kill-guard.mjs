#!/usr/bin/env node
// api-budget: github-actions-token 900/hr - PR Ready: one jobs page plus one log fetch per failed job (bounded per run).
/**
 * Fail loud when any job in the current workflow run ended with exit 137 or 143.
 *
 * Usage:
 *   GH_TOKEN=... node scripts/ci-runner-kill-guard.mjs --repo JovieInc/Jovie --run <id> [--attempt <n>]
 */
import process from 'node:process';

import { runGh } from '../packages/api-client/gh.ts';
import {
  annotateRunnerKillFailures,
  logIndicatesRunnerKill,
} from './lib/ci-typecheck-telemetry.mjs';

function argValue(argv, flag) {
  const index = argv.indexOf(flag);
  return index === -1 ? undefined : argv[index + 1];
}

async function ghJson(path, token) {
  const result = await runGh(['api', path], {
    env: { ...process.env, GH_TOKEN: token },
  });
  if (result.code !== 0) {
    throw new Error(
      result.stderr || `GitHub REST ${path} failed (${result.code})`
    );
  }
  return JSON.parse(result.stdout);
}

async function fetchFailedJobLogs(repo, runId, attempt, token) {
  const jobs = await ghJson(
    `repos/${repo}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100`,
    token
  );
  /** @type {{ name: string, id: number }[]} */
  const failed = (jobs.jobs ?? []).filter(job => job.conclusion === 'failure');
  /** @type {{ jobName: string, snippet: string }[]} */
  const hits = [];
  for (const job of failed) {
    const result = await runGh(
      ['api', `repos/${repo}/actions/jobs/${job.id}/logs`],
      { env: { ...process.env, GH_TOKEN: token } }
    );
    if (result.code !== 0) continue;
    const tail = result.stdout.split('\n').slice(-80).join('\n');
    if (logIndicatesRunnerKill(tail)) {
      hits.push({ jobName: job.name ?? String(job.id), snippet: tail });
    }
  }
  return hits;
}

async function main() {
  const argv = process.argv.slice(2);
  const repo = argValue(argv, '--repo') ?? process.env.GITHUB_REPOSITORY;
  const runId = argValue(argv, '--run') ?? process.env.GITHUB_RUN_ID;
  const attempt =
    argValue(argv, '--attempt') ?? process.env.GITHUB_RUN_ATTEMPT ?? '1';
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  if (!repo || !runId || !token) {
    console.error(
      'ci-runner-kill-guard: needs --repo, --run, and GH_TOKEN/GITHUB_TOKEN'
    );
    process.exit(2);
  }

  const hits = await fetchFailedJobLogs(repo, runId, attempt, token);
  if (hits.length === 0) {
    console.log(
      '[ci-runner-kill-guard] no runner-kill signatures in failed jobs'
    );
    return;
  }

  annotateRunnerKillFailures(hits.map(hit => ({ laneId: hit.jobName })));
  for (const hit of hits) {
    console.error(
      `::error title=Workflow runner kill detected::${hit.jobName} log shows OOM/SIGTERM (137/143)`
    );
  }
  process.exit(1);
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
