// What counts as merge-queue proof that lets main skip re-running the queue's
// lanes, and which merge-group jobs may fail without voiding that proof.
// A queue run proves main when it tested the exact tree main now has and every
// required job passed. These advisory jobs do not block staging or production
// when they fail (production-controller.yml admits the sealed aggregate and
// never reads Storybook, per production-drift.test.mjs); main still names them
// so a red lane files a repair issue instead of rotting silently.
const SHA_PATTERN = /^[0-9a-f]{40}$/;

const ADVISORY_QUEUE_JOBS = [
  // Lighthouse (dashboard gate) runs post-merge on main (JOV-17045), not here.
  /^Storybook Surface Matrix \(combined\)(?: \(.+\))?$/,
];

const ACTIVE = new Set([
  'queued',
  'in_progress',
  'pending',
  'waiting',
  'requested',
]);
const PROVING_RUN_CONCLUSIONS = new Set(['success', 'failure']);
const HOUSEKEEPING = 'Merge Group Supersede Older Runs';

export function isExactQueueRun(run, sha) {
  // The native main queue ref and exact commit bind the base, tree and CI
  // configuration. The caller gets runs from the repository's CI workflow.
  return (
    SHA_PATTERN.test(sha) &&
    run.event === 'merge_group' &&
    run.head_sha === sha &&
    /^gh-readonly-queue\/main\/.+/.test(run.head_branch ?? '') &&
    Number.isSafeInteger(run.id) &&
    run.id > 0 &&
    Number.isSafeInteger(run.run_attempt) &&
    run.run_attempt > 0 &&
    (run.status === 'completed'
      ? PROVING_RUN_CONCLUSIONS.has(run.conclusion)
      : ACTIVE.has(run.status) && run.conclusion == null)
  );
}

const PASSING = new Set(['success', 'skipped', 'neutral']);

const passed = job =>
  job?.status === 'completed' && PASSING.has(String(job?.conclusion));

const advisory = job =>
  ADVISORY_QUEUE_JOBS.some(pattern => pattern.test(String(job?.name ?? '')));

/**
 * Names of advisory jobs without a confirmed pass. They are reported, not
 * enforced: nothing downstream holds a release on them.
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
  return jobs.every(
    job =>
      passed(job) ||
      advisory(job) ||
      (job.name === HOUSEKEEPING &&
        ACTIVE.has(job.status) &&
        [null, 'success'].includes(job.conclusion))
  );
}

export const MERGE_SUITE_SCOPE_FULL = 'full_web_units';
export const MERGE_SUITE_SCOPE_ORDINARY = 'ordinary_admission';
const MERGE_SUITE_SCOPE_JOB_PREFIX = 'Merge Suite Scope / ';

/**
 * Job name that encodes the merge-group suite scope for main provenance.
 * @param {string} scope
 */
export function mergeSuiteScopeJobName(scope) {
  return `${MERGE_SUITE_SCOPE_JOB_PREFIX}${scope}`;
}

/**
 * Resolve the suite scope claimed by successful merge-group jobs.
 * Require a single, explicit successful scope claim.
 * @param {Array<{ name?: string, status?: string, conclusion?: string }>} jobs
 */
export function resolveMergeSuiteScope(jobs) {
  const claims = jobs.filter(job =>
    String(job.name ?? '').startsWith(MERGE_SUITE_SCOPE_JOB_PREFIX)
  );
  const [claim] = claims;
  return claims.length === 1 &&
    claim.status === 'completed' &&
    claim.conclusion === 'success'
    ? claim.name.slice(MERGE_SUITE_SCOPE_JOB_PREFIX.length)
    : null;
}

/**
 * True when the queue run is still going and its suite-scope claim is the only
 * proof missing. PR Ready merges the commit, but the claim is a separate job
 * that starts after it. When runners are busy, main reads the run before that
 * job has a runner.
 * @param {Record<string, unknown>} run
 * @param {Array<{ name?: string, status?: string, conclusion?: string }>} jobs
 * @param {string} sha
 */
export function awaitsOnlyMergeSuiteScope(run, jobs, sha) {
  if (!isExactQueueRun(run, sha) || !ACTIVE.has(String(run.status))) {
    return false;
  }
  const isClaim = job =>
    String(job.name ?? '').startsWith(MERGE_SUITE_SCOPE_JOB_PREFIX);
  const claims = jobs.filter(isClaim);
  const others = jobs.filter(job => !isClaim(job));
  return (
    claims.length <= 1 &&
    claims.every(job => ACTIVE.has(job.status) && job.conclusion == null) &&
    others.filter(job => job.name === 'PR Ready').length === 1 &&
    others.some(isSuccessfulPrReady) &&
    requiredQueueJobsPassed(others) &&
    hasCompleteWebMatrix(others)
  );
}

function hasCompleteWebMatrix(jobs) {
  const shards = jobs.filter(job =>
    /^Unit Tests \(\d+\/\d+\)|^Unit Tests \(packages\/ui\)$/.test(job.name)
  );
  // Path selection may skip the matrix entirely. When GitHub shows expanded
  // jobs, require the complete matrix that the full-scope job depended on.
  if (shards.length === 0) return true;
  const names = new Set(
    shards.filter(job => job.conclusion === 'success').map(job => job.name)
  );
  return (
    shards.length === 15 &&
    names.has('Unit Tests (packages/ui)') &&
    Array.from(
      { length: 14 },
      (_, index) => `Unit Tests (${index + 1}/14)`
    ).every(name => names.has(name))
  );
}

export const isSuccessfulPrReady = job =>
  job.name === 'PR Ready' &&
  job.status === 'completed' &&
  job.conclusion === 'success';

/**
 * Exact merge-group PR Ready proof that may authorize main to skip duplicate lanes.
 * PR Ready checks the selected lanes and the scope job depends on its result.
 * Both must be successful on the same attempt.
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
  return runs.some(run => {
    if (!isExactQueueRun(run, sha)) return false;
    const jobs = jobsByRun.get(Number(run.id)) ?? [];
    return (
      jobs.filter(job => job.name === 'PR Ready').length === 1 &&
      jobs.some(isSuccessfulPrReady) &&
      requiredQueueJobsPassed(jobs) &&
      resolveMergeSuiteScope(jobs) === requiredScope &&
      (requiredScope !== MERGE_SUITE_SCOPE_FULL || hasCompleteWebMatrix(jobs))
    );
  });
}
