#!/usr/bin/env node
// api-budget: github-user-core 310/hr - manual one-off proof run: at most 5 run-list pages plus one jobs read per sampled run, capped at 300 runs; stops below 1,500 remaining.
/**
 * Gem-vs-hosted proof for merge-group unit routing (JOV-17653).
 * Classifies recent successful merge-group CI runs by where their
 * "Unit Tests (...)" jobs ran (jovie-runner = Gem, ubuntu-24.04 = hosted)
 * and prints p50/p90 of shard durations and run wall-clock for each class.
 *
 * Usage: node scripts/unit-route-gem-vs-hosted.mjs [--runs 120] [--json]
 * Reads at most 2 REST calls per run and stops when fewer than 1,500 core
 * calls remain.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { percentile } from './lib/stats.mjs';

const UNIT_JOB = /^Unit Tests \(/;
const MIN_CORE_REMAINING = 1500;

const seconds = (start, end) => (Date.parse(end) - Date.parse(start)) / 1000;

/** Classify one run from its jobs; null when the unit jobs are mixed or absent. */
export function classifyRun(run, jobs, policy) {
  const units = jobs.filter(
    job =>
      UNIT_JOB.test(job.name ?? '') &&
      job.conclusion === 'success' &&
      job.started_at &&
      job.completed_at
  );
  if (units.length === 0) return null;
  const classes = new Set(
    units.map(job =>
      (job.labels ?? []).includes(policy.fixedRunnerLabel)
        ? 'gem'
        : (job.labels ?? []).includes(policy.hostedRunnerLabel)
          ? 'hosted'
          : 'other'
    )
  );
  if (classes.size !== 1 || classes.has('other')) return null;
  return {
    id: run.id,
    runner: [...classes][0],
    wallSeconds: seconds(run.run_started_at, run.updated_at),
    shardSeconds: units.map(job => seconds(job.started_at, job.completed_at)),
  };
}

export function summarize(samples) {
  const out = {};
  for (const runner of ['gem', 'hosted']) {
    const runs = samples.filter(sample => sample.runner === runner);
    const shards = runs.flatMap(sample => sample.shardSeconds);
    const wall = runs.map(sample => sample.wallSeconds);
    out[runner] = {
      mergeGroups: runs.length,
      shardP50: percentile(shards, 50),
      shardP90: percentile(shards, 90),
      wallP50: percentile(wall, 50),
      wallP90: percentile(wall, 90),
    };
  }
  const enough = out.gem.mergeGroups >= 30 && out.hosted.mergeGroups >= 30;
  const gemFaster =
    enough &&
    out.gem.wallP50 < out.hosted.wallP50 &&
    out.gem.shardP50 < out.hosted.shardP50;
  return {
    ...out,
    enough,
    verdict: !enough
      ? 'insufficient-sample'
      : gemFaster
        ? 'gem-faster'
        : 'hosted-faster-or-equal',
  };
}

const API_CLIENT_CLI = resolve(
  fileURLToPath(import.meta.url),
  '../../packages/api-client/cli.ts'
);
const gh = args =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [API_CLIENT_CLI, 'gh', '--priority', 'report', '--', 'api', ...args],
      { encoding: 'utf8', timeout: 30_000, maxBuffer: 64 * 1024 * 1024 }
    )
  );

async function main() {
  const argv = process.argv.slice(2);
  const runsArg = argv.indexOf('--runs');
  const limit = Math.min(
    300,
    Number(runsArg >= 0 ? argv[runsArg + 1] : 120) || 120
  );
  const repo = process.env.GH_REPO ?? 'JovieInc/Jovie';
  const policy = JSON.parse(
    readFileSync(
      resolve(
        fileURLToPath(import.meta.url),
        '../lib/unit-runner-route-policy.json'
      ),
      'utf8'
    )
  );
  const samples = [];
  for (
    let page = 1;
    samples.length < limit && page <= Math.ceil(limit / 100) + 2;
    page++
  ) {
    const listed = gh([
      '--method',
      'GET',
      `repos/${repo}/actions/workflows/ci.yml/runs?event=merge_group&status=success&per_page=100&page=${page}`,
    ]);
    const runs = listed.workflow_runs ?? [];
    if (runs.length === 0) break;
    for (const run of runs) {
      if (samples.length >= limit) break;
      const remaining = gh(['rate_limit']).resources?.core?.remaining ?? 0;
      if (remaining < MIN_CORE_REMAINING) {
        console.error(`Stopping: ${remaining} core calls remain.`);
        page = Infinity;
        break;
      }
      const jobs =
        gh([
          '--method',
          'GET',
          `repos/${repo}/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?filter=latest&per_page=100`,
        ]).jobs ?? [];
      const sample = classifyRun(run, jobs, policy);
      if (sample) samples.push(sample);
    }
  }
  const summary = summarize(samples);
  if (argv.includes('--json')) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }
  for (const runner of ['gem', 'hosted']) {
    const row = summary[runner];
    console.log(
      `${runner}: ${row.mergeGroups} merge groups; shard p50 ${row.shardP50}s p90 ${row.shardP90}s; wall p50 ${row.wallP50}s p90 ${row.wallP90}s`
    );
  }
  console.log(`verdict: ${summary.verdict}`);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch(error => {
    console.error(error?.message ?? error);
    process.exitCode = 1;
  });
}
