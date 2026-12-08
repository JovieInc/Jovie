#!/usr/bin/env node
/**
 * JOV-17039: print billed-minute and short-job counts for one merge_group CI run.
 * Usage: node scripts/merge-group-billing-report.mjs <run_id>
 */
import { spawnSync } from 'node:child_process';
import { summarizeMergeGroupRunJobs } from './lib/merge-group-billing-sample.mjs';

const runId = process.argv[2];
if (!runId) {
  console.error('Usage: node scripts/merge-group-billing-report.mjs <run_id>');
  process.exit(2);
}

const jobsJson = spawnSync(
  'gh',
  [
    'api',
    `repos/JovieInc/Jovie/actions/runs/${runId}/jobs`,
    '--paginate',
    '-q',
    '.jobs[] | {id, name, conclusion, started_at, completed_at}',
  ],
  { encoding: 'utf8' }
);
if (jobsJson.status !== 0) {
  console.error(jobsJson.stderr || jobsJson.stdout);
  process.exit(jobsJson.status ?? 1);
}

const jobs = jobsJson.stdout
  .trim()
  .split('\n')
  .filter(Boolean)
  .map(line => JSON.parse(line));

const summary = summarizeMergeGroupRunJobs(jobs);
console.log(JSON.stringify({ runId: Number(runId), ...summary }, null, 2));
