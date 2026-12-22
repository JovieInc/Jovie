import { readGithubJson } from './github-json-read.mjs';

/**
 * Early warning for runner starvation in the native merge queue (JOV-17305).
 *
 * On 2026-12-22 merge_group jobs waited 3-5 minutes for a hosted runner
 * (0.1 minutes normally) once the queue and PR checks asked for more than the
 * org's 120 concurrent jobs. Groups then ran past the check timeout and were
 * removed, and every removal rebuilt the wave, so nothing merged for 94
 * minutes. The 60-minute stall budget fires only after that. This reads how
 * long merge_group jobs wait for a runner, so starvation is red before groups
 * time out. Capy's enroll controller pauses queue admission at the same bar.
 */
export const RUNNER_WAIT_BAR_MINUTES = 2;
const MAX_RUNS = 4;
const WINDOW_MINUTES = 15;
const MIN_SAMPLES = 5;

/**
 * @param {number[]} values
 * @param {number} fraction
 */
function quantile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[
    Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))
  ];
}

/**
 * Wait in minutes for each merge_group job that started in the last window,
 * plus each job still waiting (counted at its age so far).
 * @param {Array<{ status?: string, created_at?: string, started_at?: string | null }>} jobs
 * @param {number} nowMs
 */
export function runnerWaits(jobs, nowMs) {
  const since = nowMs - WINDOW_MINUTES * 60_000;
  /** @type {number[]} */
  const waits = [];
  for (const job of jobs) {
    const created = Date.parse(job.created_at ?? '');
    if (!Number.isFinite(created)) continue;
    if (job.status === 'queued') {
      waits.push((nowMs - created) / 60_000);
      continue;
    }
    const started = Date.parse(job.started_at ?? '');
    if (Number.isFinite(started) && started >= since)
      waits.push(Math.max(0, started - created) / 60_000);
  }
  return waits;
}

/**
 * @param {{ repo: string, fetchImpl: typeof fetch, token: string, apiUrl: string, nowMs: number }} args
 */
export async function observeMergeGroupRunnerWait({
  repo,
  fetchImpl,
  token,
  apiUrl,
  nowMs,
}) {
  const runsUrl = `${apiUrl}/repos/${repo}/actions/runs?event=merge_group&per_page=20`;
  const runs = await readGithubJson(runsUrl, {
    fetchImpl,
    token,
    apiUrl,
    nowMs,
  });
  if (!runs.ok) return { ok: false, reason: `runner-wait-${runs.reason}` };
  const active = (runs.body?.workflow_runs ?? [])
    .filter(run => run?.status === 'queued' || run?.status === 'in_progress')
    .slice(0, MAX_RUNS);
  /** @type {number[]} */
  const waits = [];
  for (const run of active) {
    const jobs = await readGithubJson(
      `${apiUrl}/repos/${repo}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`,
      { fetchImpl, token, apiUrl, nowMs }
    );
    if (!jobs.ok) return { ok: false, reason: `runner-wait-${jobs.reason}` };
    waits.push(...runnerWaits(jobs.body?.jobs ?? [], nowMs));
  }
  if (waits.length < MIN_SAMPLES)
    return {
      ok: true,
      starved: false,
      samples: waits.length,
      reason: 'runner-wait-too-few-samples',
    };
  const p90 = Math.round(quantile(waits, 0.9) * 10) / 10;
  const starved = p90 > RUNNER_WAIT_BAR_MINUTES;
  return {
    ok: true,
    starved,
    samples: waits.length,
    p90Minutes: p90,
    reason: starved
      ? `runner-starved-p90-${p90}m-over-${RUNNER_WAIT_BAR_MINUTES}m`
      : `runner-wait-p90-${p90}m`,
  };
}
