/**
 * Defer non-required fleet workflows while merge_group runs are queued or in
 * progress on main (P0 runner contention, JOV-17135). Reversible via repository
 * variable FLEET_YIELD_TO_MERGE_QUEUE=false.
 */
import { readGithubJson } from './github-json-read.mjs';

const MERGE_GROUP_EVENT = 'merge_group';

/**
 * @param {{ repo: string, token: string, fetchImpl?: typeof fetch, apiUrl?: string }} args
 */
export async function countActiveMergeGroupRuns({
  repo,
  token,
  fetchImpl = fetch,
  apiUrl,
}) {
  if (!repo || !token) return { ok: false, reason: 'missing-repo-or-token' };
  if (!apiUrl) return { ok: false, reason: 'missing-api-url' };
  let total = 0;
  for (const status of ['queued', 'in_progress']) {
    const url = `${apiUrl}/repos/${repo}/actions/runs?event=${MERGE_GROUP_EVENT}&status=${status}&per_page=1`;
    const read = await readGithubJson(url, {
      token,
      fetchImpl,
      apiUrl,
    });
    if (!read.ok)
      return { ok: false, reason: `runs-api-${status}-${read.reason}` };
    total += Number(read.body?.total_count) || 0;
  }
  return { ok: true, count: total };
}

/**
 * @param {{
 *   disabled?: boolean;
 *   forceRun?: boolean;
 *   mergeGroupRuns: number;
 *   minRuns?: number;
 * }} args
 */
export function shouldDeferFleetWork({
  disabled = false,
  forceRun = false,
  mergeGroupRuns,
  minRuns = 1,
}) {
  if (forceRun) return { defer: false, reason: 'force-run' };
  if (disabled) return { defer: false, reason: 'yield-disabled' };
  if (mergeGroupRuns >= minRuns) {
    return {
      defer: true,
      reason: `merge-group-active:${mergeGroupRuns}`,
    };
  }
  return { defer: false, reason: 'merge-group-idle' };
}

/**
 * @param {{
 *   repo: string;
 *   token: string;
 *   fetchImpl?: typeof fetch;
 *   apiUrl?: string;
 *   disabled?: boolean;
 *   forceRun?: boolean;
 *   minRuns?: number;
 * }} args
 */
export async function evaluateMergeQueueRunnerYield(args) {
  const counted = await countActiveMergeGroupRuns(args);
  if (!counted.ok) {
    return {
      defer: false,
      reason: counted.reason,
      mergeGroupRuns: null,
      unreadable: true,
    };
  }
  const decision = shouldDeferFleetWork({
    disabled: args.disabled,
    forceRun: args.forceRun,
    mergeGroupRuns: counted.count,
    minRuns: args.minRuns,
  });
  return {
    ...decision,
    mergeGroupRuns: counted.count,
    unreadable: false,
  };
}
