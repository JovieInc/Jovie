#!/usr/bin/env node
// api-budget: github-app-core 1/hr - manual merge_group billing evidence reads
/**
 * JOV-17039: print billed-minute and short-job counts for one merge_group CI run.
 * Usage: node scripts/merge-group-billing-report.mjs <run_id>
 */
import { runGh } from '../packages/api-client/gh.ts';
import { summarizeMergeGroupRunJobs } from './lib/merge-group-billing-sample.mjs';

const runId = process.argv[2];
if (!runId) {
  console.error('Usage: node scripts/merge-group-billing-report.mjs <run_id>');
  process.exit(2);
}

const page = await runGh(
  [
    'api',
    `repos/JovieInc/Jovie/actions/runs/${runId}/jobs`,
    '--paginate',
    '-q',
    '.jobs[] | {id, name, conclusion, started_at, completed_at}',
  ],
  { priority: 'report' }
);
if (page.code !== 0) {
  console.error(page.stderr || page.stdout);
  process.exit(page.code ?? 1);
}

const jobs = String(page.stdout)
  .trim()
  .split('\n')
  .filter(Boolean)
  .map(line => JSON.parse(line));

const summary = summarizeMergeGroupRunJobs(jobs);
console.log(JSON.stringify({ runId: Number(runId), ...summary }, null, 2));
