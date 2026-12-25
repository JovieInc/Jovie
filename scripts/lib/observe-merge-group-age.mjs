import { readGithubJson } from './github-json-read.mjs';

/**
 * Early warning for merge groups that are running out of time (JOV-17305).
 *
 * On 2026-12-22 the queue and PR checks asked for more than the org's 120
 * concurrent hosted jobs. Groups ran 28-40 minutes, the 30-minute check
 * timeout removed them, and every removal rebuilt the wave, so nothing merged
 * for 94 minutes. The 60-minute stall budget fired only at 16:58. This reads
 * how long the oldest active merge-group CI run has been going, so a group
 * about to time out is red first.
 *
 * Bar: 25 minutes. Successful merge-group CI runs Dec 18-22 (n=159) had p95
 * 22.9 min, and every success over 25 min came from today's starved window;
 * the slowest healthy run was 22.9 min. 25 leaves 5 minutes before the
 * 30-minute check timeout in .github/rulesets/branch-protection.yml.
 */
export const GROUP_AGE_BAR_MINUTES = 25;
// A run older than this is a leftover GitHub never closed (one merge_group run
// from Oct 12 still reads queued), not a live group.
const STALE_RUN_MINUTES = 120;
const CI_WORKFLOW_PATH = '.github/workflows/ci.yml';

/**
 * Minutes the oldest live merge-group CI run has been going.
 * @param {Array<{ status?: string, created_at?: string, path?: string }>} runs
 * @param {number} nowMs
 */
export function oldestGroupMinutes(runs, nowMs) {
  let oldest = 0;
  for (const run of runs) {
    if (run.status !== 'queued' && run.status !== 'in_progress') continue;
    if (run.path && run.path !== CI_WORKFLOW_PATH) continue;
    const created = Date.parse(run.created_at ?? '');
    if (!Number.isFinite(created)) continue;
    const minutes = (nowMs - created) / 60_000;
    if (minutes <= STALE_RUN_MINUTES) oldest = Math.max(oldest, minutes);
  }
  return Math.round(oldest * 10) / 10;
}

/**
 * @param {{ repo: string, fetchImpl: typeof fetch, token: string, apiUrl: string, nowMs: number }} args
 */
export async function observeMergeGroupAge({
  repo,
  fetchImpl,
  token,
  apiUrl,
  nowMs,
}) {
  const runs = await readGithubJson(
    `${apiUrl}/repos/${repo}/actions/runs?event=merge_group&per_page=30`,
    { fetchImpl, token, apiUrl, nowMs }
  );
  if (!runs.ok)
    return { ok: false, slow: false, reason: `group-age-${runs.reason}` };
  const minutes = oldestGroupMinutes(runs.body?.workflow_runs ?? [], nowMs);
  const slow = minutes > GROUP_AGE_BAR_MINUTES;
  return {
    ok: true,
    slow,
    oldestMinutes: minutes,
    reason: slow
      ? `merge-group-running-${minutes}m-over-${GROUP_AGE_BAR_MINUTES}m`
      : `merge-group-oldest-${minutes}m`,
  };
}
