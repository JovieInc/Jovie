#!/usr/bin/env node
// Writes docs/metrics/merge-to-live-latest.json for Summer's digest.
// api-budget: github-app-core 60/hr - one run list, then up to 40 job reads and one associated-pulls read per promoted generation
// Usage: node scripts/merge-to-live.mjs [--runs 40] [--limit 10] [--no-write]
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runGh } from '../packages/api-client/gh.ts';
import {
  digestBlock,
  mainMergeTime,
  promotionRows,
  summarize,
} from './lib/merge-to-live.mjs';

const args = process.argv.slice(2);
const arg = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
const repo = process.env.GITHUB_REPOSITORY ?? 'JovieInc/Jovie';
let remainingReads = 60;
const gh = async path => {
  remainingReads--;
  const result = await runGh(['api', path], { priority: 'report' });
  if (result.code !== 0)
    throw new Error(`GitHub read failed (exit ${result.code})`);
  return JSON.parse(result.stdout);
};

const maxRuns = Number(arg('--runs', 40));
const limit = Number(arg('--limit', 10));
const listed = (
  await gh(
    `repos/${repo}/actions/workflows/production-controller.yml/runs?per_page=${maxRuns}&status=completed`
  )
).workflow_runs;

const runs = [];
const mergeTimes = new Map();
for (const run of listed) {
  if (!remainingReads) break;
  const sha = /Controller ([0-9a-f]{40})/.exec(run.display_title ?? '')?.[1];
  if (!sha) continue;
  const jobs = (
    await gh(
      `repos/${repo}/actions/runs/${run.id}/jobs?per_page=100&filter=latest`
    )
  ).jobs;
  if (
    !jobs.some(
      j => /Promote to Production$/.test(j.name) && j.conclusion === 'success'
    )
  )
    continue;
  if (!mergeTimes.has(sha)) {
    if (!remainingReads) break;
    mergeTimes.set(
      sha,
      mainMergeTime(
        sha,
        await gh(`repos/${repo}/commits/${sha}/pulls?per_page=100`)
      )
    );
  }
  const mergedAt = mergeTimes.get(sha);
  if (!mergedAt) {
    console.warn(`No exact main PR merge for ${sha}; excluding promotion.`);
    continue;
  }
  runs.push({ run, jobs, mergedAt });
  if (runs.length >= limit * 2) break;
}

const summary = summarize(promotionRows(runs), { limit });
console.log(digestBlock(summary));
if (!args.includes('--no-write'))
  writeFileSync(
    resolve(import.meta.dirname, '../docs/metrics/merge-to-live-latest.json'),
    `${JSON.stringify(summary, null, 2)}\n`
  );
