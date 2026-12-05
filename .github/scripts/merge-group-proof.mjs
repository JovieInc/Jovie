// What counts as merge-queue proof that lets main skip re-running the queue's
// lanes, and which merge-group jobs may fail without voiding that proof.
// A queue run proves main when it tested the exact tree main now has and every
// required job passed. These advisory jobs do not block staging when they
// fail, but main still names them, alerts on them, and production still holds
// on a red Storybook Surface Matrix (see production-controller.yml).
const SHA_PATTERN = /^[0-9a-f]{40}$/;

const ADVISORY_QUEUE_JOBS = [
  /^Lighthouse \(dashboard gate\)$/,
  /^Storybook Surface Matrix \(combined\)(?: \(.+\))?$/,
];

// A cancelled or timed-out run never proves anything.
export const PROVING_RUN_CONCLUSIONS = new Set(['success', 'failure']);

const PASSING = new Set(['success', 'skipped', 'neutral']);

const passed = job =>
  job?.status === 'completed' && PASSING.has(String(job?.conclusion));

const advisory = job =>
  ADVISORY_QUEUE_JOBS.some(pattern => pattern.test(String(job?.name ?? '')));

/**
 * Names of advisory jobs that did not pass in a merge-group run.
 * @param {Array<{ name?: string, status?: string, conclusion?: string }>} jobs
 */
export function advisoryQueueFailures(jobs) {
  return (jobs ?? [])
    .filter(job => !passed(job) && advisory(job))
    .map(job => String(job.name));
}

/**
 * True when every job that did not pass is advisory. An unknown failing job
 * counts as required, so it still blocks the reuse.
 * @param {Array<{ name?: string, status?: string, conclusion?: string }>} jobs
 */
function requiredQueueJobsPassed(jobs) {
  return (jobs ?? []).every(job => passed(job) || advisory(job));
}

export const MERGE_SUITE_SCOPE_FULL = 'full_web_units';
export const MERGE_SUITE_SCOPE_ORDINARY = 'ordinary_admission';
const MERGE_SUITE_SCOPE_JOB_PREFIX = 'Merge Suite Scope / ';
const MERGE_SUITE_SCOPE_LEGACY = 'legacy_unscoped';

/**
 * Job name that encodes the merge-group suite scope for main provenance.
 * @param {string} scope
 */
export function mergeSuiteScopeJobName(scope) {
  return `${MERGE_SUITE_SCOPE_JOB_PREFIX}${scope}`;
}

/**
 * Resolve the suite scope claimed by successful merge-group jobs.
 * Legacy runs with no scope job remain full-scope so current main skip stays valid.
 * @param {Array<{ name?: string, status?: string, conclusion?: string }>} jobs
 */
export function resolveMergeSuiteScope(jobs) {
  const successful = [];
  let sawScopeJob = false;
  for (const job of jobs ?? []) {
    const name = String(job?.name ?? '');
    if (!name.startsWith(MERGE_SUITE_SCOPE_JOB_PREFIX)) continue;
    sawScopeJob = true;
    if (job.status === 'completed' && job.conclusion === 'success') {
      successful.push(name.slice(MERGE_SUITE_SCOPE_JOB_PREFIX.length));
    }
  }
  if (successful.includes(MERGE_SUITE_SCOPE_FULL))
    return MERGE_SUITE_SCOPE_FULL;
  if (successful.includes(MERGE_SUITE_SCOPE_ORDINARY)) {
    return MERGE_SUITE_SCOPE_ORDINARY;
  }
  if (sawScopeJob) return null;
  return MERGE_SUITE_SCOPE_LEGACY;
}

export const isSuccessfulPrReady = job =>
  job.name === 'PR Ready' &&
  job.status === 'completed' &&
  job.conclusion === 'success';

/**
 * Exact merge-group PR Ready proof that may authorize main to skip duplicate lanes.
 * Only full_web_units (or legacy unscoped runs) authorize that skip. An
 * ordinary_admission scope is intentional for a later shrink and must force main
 * to re-run the full unit/build contract.
 * @param {{
 *   sha: string,
 *   runs: Array<Record<string, unknown>>,
 *   jobsByRun: Map<number, Array<Record<string, unknown>>>,
 *   requiredScope?: string,
 * }} input
 */
export function hasExactSuccessfulMergeGroupProof({
  sha,
  runs,
  jobsByRun,
  requiredScope = MERGE_SUITE_SCOPE_FULL,
}) {
  if (!SHA_PATTERN.test(sha)) return false;
  return runs.some(run => {
    if (
      run.event !== 'merge_group' ||
      run.head_sha !== sha ||
      run.status !== 'completed' ||
      !PROVING_RUN_CONCLUSIONS.has(String(run.conclusion))
    ) {
      return false;
    }

    const runId = Number(run.id);
    if (!Number.isFinite(runId)) return false;
    const jobs = jobsByRun.get(runId) ?? [];
    if (!jobs.some(isSuccessfulPrReady)) return false;
    if (!requiredQueueJobsPassed(jobs)) return false;

    const scope = resolveMergeSuiteScope(jobs);
    if (scope === MERGE_SUITE_SCOPE_LEGACY) {
      return requiredScope === MERGE_SUITE_SCOPE_FULL;
    }
    return scope === requiredScope;
  });
}
