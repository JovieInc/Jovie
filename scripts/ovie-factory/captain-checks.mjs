#!/usr/bin/env node
// api-budget: github-app-core 60/hr - at most two runs an hour, each up to 31 reads (run lists, then the jobs of up to 30 runs)
/**
 * The live Checks captains are measured by, in one file so one version covers
 * all of what a verdict rests on. Exit 0 met, 1 not met, 2 can't tell.
 *
 *   node scripts/ovie-factory/captain-checks.mjs build-once
 *     The last three releases that went live were each built once, so jov.ie
 *     serves the exact build that was tested.
 *   node scripts/ovie-factory/captain-checks.mjs golden-path
 *     The last three production certifications, each on a different commit, all
 *     passed: a stranger can sign up, set up and pay.
 */
import { pathToFileURL } from 'node:url';
import { runGh } from '../../packages/api-client/gh.ts';

const REPO = 'repos/JovieInc/Jovie/actions';
const NEEDED = 3;
const LONG_MS = 120_000;

async function read(path) {
  const result = await runGh(['api', `${REPO}/${path}`], {
    priority: 'report',
  });
  if (result.code !== 0) {
    console.error(`GitHub read failed: ${path}`);
    process.exit(2);
  }
  return JSON.parse(result.stdout);
}
const runsOf = async (workflow, count) =>
  (await read(`workflows/${workflow}/runs?per_page=${count}&status=completed`))
    .workflow_runs;
const jobsOf = async run =>
  (await read(`runs/${run.id}/jobs?per_page=100&filter=latest`)).jobs;

/** Counted by name and time, so a renamed or split build still shows. */
export const buildSteps = jobs =>
  jobs
    .flatMap(job => job.steps ?? [])
    .filter(
      step =>
        /build/iu.test(step.name) &&
        !/prove|gate|setup|restore|measure/iu.test(step.name) &&
        step.conclusion === 'success' &&
        Date.parse(step.completed_at) - Date.parse(step.started_at) >= LONG_MS
    )
    .map(step => step.name);

export const wentLive = jobs =>
  jobs.some(
    job =>
      /Promote to Production$/u.test(job.name) && job.conclusion === 'success'
  );

/** The certification's verdict in one run, or null when it gave none. */
export function certified(jobs) {
  const job = jobs.find(j => /^Golden Path Certification/u.test(j.name));
  return job && ['success', 'failure'].includes(job.conclusion)
    ? job.conclusion === 'success'
    : null;
}

/** Fewer than three to judge is "can't tell", never a pass. */
export const exitCode = verdicts =>
  verdicts.length < NEEDED ? 2 : verdicts.every(Boolean) ? 0 : 1;

async function buildOnce() {
  const staging = await runsOf('staging-controller.yml', 100);
  const releases = [];
  for (const run of await runsOf('production-controller.yml', 60)) {
    if (releases.length === NEEDED) break;
    const sha = /Controller ([0-9a-f]{40})/u.exec(run.display_title)?.[1];
    if (!sha || run.conclusion !== 'success') continue;
    if (releases.some(r => r.sha === sha)) continue;
    // A superseded run ends in seconds without a release; skip the read.
    if (Date.parse(run.updated_at) - Date.parse(run.run_started_at) < 600_000)
      continue;
    const jobs = await jobsOf(run);
    const tested = staging.find(
      r => r.display_title.startsWith(sha) && r.conclusion === 'success'
    );
    if (!wentLive(jobs) || !tested) continue;
    const steps = [...buildSteps(await jobsOf(tested)), ...buildSteps(jobs)];
    releases.push({ sha, builds: steps.length, steps });
  }
  return { releases, code: exitCode(releases.map(r => r.builds === 1)) };
}

async function goldenPath() {
  const seen = [];
  const runs = await runsOf('postdeploy-probes.yml', 100);
  for (const run of runs
    .filter(r => r.conclusion !== 'cancelled')
    .slice(0, 30)) {
    if (seen.length === NEEDED) break;
    if (seen.some(s => s.sha === run.head_sha)) continue;
    const passed = certified(await jobsOf(run));
    if (passed !== null)
      seen.push({ sha: run.head_sha, passed, at: run.run_started_at });
  }
  return { seen, code: exitCode(seen.map(s => s.passed)) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const check = { 'build-once': buildOnce, 'golden-path': goldenPath }[
    process.argv[2]
  ];
  if (!check)
    throw new Error('Usage: captain-checks.mjs build-once|golden-path');
  const { code, ...result } = await check();
  console.log(JSON.stringify(result));
  process.exitCode = code;
}
