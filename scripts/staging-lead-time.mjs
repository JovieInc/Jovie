#!/usr/bin/env node
// Times one staging generation from merge to staging alias (JOV-16161) and
// writes the verdict for report-outcome. Runs in Staging Controller's
// staging-result job after every staging generation.
// api-budget: github-actions-token 120/hr - one paged jobs read (1 to 2 calls) per staging generation, at most about 60 generations an hour
// Env: GITHUB_REPOSITORY, CONTROLLER_RUN_ID, EXACT_SHA, STAGING_OUTCOME,
// MERGED_AT (the source CI run's created_at), GITHUB_OUTPUT, GITHUB_STEP_SUMMARY.
import { appendFileSync, writeFileSync } from 'node:fs';
import { runGh } from '../packages/api-client/gh.ts';
import { measure } from './lib/staging-lead-time.mjs';

const env = process.env;
const MAX_PAGES = 5;

async function readJobs(repo, runId) {
  const jobs = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = await runGh(
      [
        'api',
        `repos/${repo}/actions/runs/${runId}/jobs?filter=latest&per_page=100&page=${page}`,
      ],
      { priority: 'report' }
    );
    if (result.deferred || result.code === 75)
      throw Object.assign(new Error('GitHub quota deferred the jobs read'), {
        deferred: true,
      });
    if (result.code !== 0)
      throw new Error(`jobs read failed (exit ${result.code})`);
    const body = JSON.parse(result.stdout);
    const batch = body.jobs ?? [];
    jobs.push(...batch);
    if (batch.length < 100 || jobs.length >= Number(body.total_count ?? 0))
      return jobs;
  }
  return jobs;
}

async function main() {
  const sha = env.EXACT_SHA ?? '';
  const outcome = env.STAGING_OUTCOME ?? '';
  let jobs = [];
  let readError = '';
  let deferred = false;
  if (outcome === 'deployed') {
    try {
      jobs = await readJobs(env.GITHUB_REPOSITORY, env.CONTROLLER_RUN_ID);
    } catch (error) {
      readError = ` ${error?.message ?? error}`;
      deferred = Boolean(error?.deferred);
    }
  }
  const sample = measure({ sha, outcome, mergedAt: env.MERGED_AT, jobs });
  if (readError) sample.detail += readError;
  // A rate limit is infrastructure, not a verdict: warn and leave the repair
  // issue as it stands; the next generation measures again.
  if (deferred) {
    sample.conclusion = 'skip';
    console.log(`::warning title=Merge to staging not timed::${sample.detail}`);
  }
  writeFileSync(
    env.SAMPLE_PATH ?? 'staging-lead-time.json',
    `${JSON.stringify(sample, null, 2)}\n`
  );
  const line = `Merge to staging: ${sample.verdict}. ${sample.detail}`;
  console.log(line);
  if (env.GITHUB_STEP_SUMMARY)
    appendFileSync(env.GITHUB_STEP_SUMMARY, `${line}\n`);
  if (env.GITHUB_OUTPUT)
    appendFileSync(
      env.GITHUB_OUTPUT,
      `conclusion=${sample.conclusion}\ndetail=${sample.detail.replace(/\n/g, ' ')}\n`
    );
}

main().catch(error => {
  // Never silent: an eval crash becomes a red outcome that files a repair.
  const detail = `Merge-to-staging eval crashed: ${error?.message ?? error}`;
  console.error(detail);
  if (env.GITHUB_OUTPUT)
    appendFileSync(env.GITHUB_OUTPUT, `conclusion=failure\ndetail=${detail}\n`);
});
