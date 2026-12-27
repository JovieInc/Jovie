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
 * Names of advisory jobs that finished without a pass. A job that is still
 * running is not a failure: main must not file a repair issue for it, and
 * must not close one either. The finished outcome is reported after the
 * queue run completes.
 * @param {Array<{ name?: string, status?: string, conclusion?: string }>} jobs
 */
export function advisoryQueueFailures(jobs) {
  return (jobs ?? [])
    .filter(job => advisory(job) && job?.status === 'completed' && !passed(job))
    .map(job => String(job.name));
}

/**
 * What the advisory repair report should do with the jobs main or the
 * finished queue run can see. skip neither files nor resolves. failure files
 * one issue. success resolves the open issue. A missing lane, a lane that
 * has not finished, or a lane that was skipped is skip: an unread or
 * unselected lane must not close an open repair issue.
 * @param {Array<{ name?: string, status?: string, conclusion?: string }>} jobs
 * @returns {'skip' | 'failure' | 'success'}
 */
export function advisoryReportDecision(jobs) {
  const lanes = (jobs ?? []).filter(advisory);
  if (lanes.length === 0) return 'skip';
  if (lanes.some(job => job?.status !== 'completed')) return 'skip';
  if (lanes.some(job => !passed(job))) return 'failure';
  if (lanes.some(job => job?.conclusion === 'success')) return 'success';
  return 'skip';
}

/**
 * The post-queue report. Skip unless the list is complete and that attempt
 * has exactly one successful PR Ready job. An ejected group must not file a
 * main repair issue or close a real one. A lane that finished only as
 * cancelled, with no real failure, is also skip: this workflow can see that
 * conclusion, and a cancellation is not a red lane.
 * @param {Array<{ name?: string, status?: string, conclusion?: string }>} jobs
 * @param {{ complete?: boolean }} [options]
 * @returns {'skip' | 'failure' | 'success'}
 */
export function advisoryReportFromJobs(jobs, { complete = true } = {}) {
  if (!complete) return 'skip';
  const list = jobs ?? [];
  if (list.filter(isSuccessfulPrReady).length !== 1) return 'skip';
  const decision = advisoryReportDecision(list);
  if (decision !== 'failure') return decision;
  const misses = list.filter(
    job => advisory(job) && job?.status === 'completed' && !passed(job)
  );
  if (
    misses.length > 0 &&
    misses.every(job => job?.conclusion === 'cancelled')
  ) {
    return 'skip';
  }
  return 'failure';
}

/**
 * Fields main attaches when a finished advisory lane is worth reporting.
 * A skip stays absent, so an unread lane cannot look like a report.
 * @param {Array<{ name?: string, status?: string, conclusion?: string }>} jobs
 * @returns {{ advisoryReport?: 'failure' | 'success', advisoryFailures?: string[] }}
 */
export function advisoryProofFields(jobs) {
  const advisoryReport = advisoryReportDecision(jobs);
  const advisoryFailures = advisoryQueueFailures(jobs);
  return {
    ...(advisoryReport === 'skip' ? {} : { advisoryReport }),
    ...(advisoryFailures.length ? { advisoryFailures } : {}),
  };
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
 * Job or step name that encodes the merge-group suite scope for main provenance.
 * @param {string} scope
 */
export function mergeSuiteScopeJobName(scope) {
  return `${MERGE_SUITE_SCOPE_JOB_PREFIX}${scope}`;
}

export const isSuccessfulPrReady = job =>
  job.name === 'PR Ready' &&
  job.status === 'completed' &&
  job.conclusion === 'success';

function successfulScopeName(name, status, conclusion) {
  const text = String(name ?? '');
  if (!text.startsWith(MERGE_SUITE_SCOPE_JOB_PREFIX)) return null;
  if (status !== 'completed' || conclusion !== 'success') return null;
  return text.slice(MERGE_SUITE_SCOPE_JOB_PREFIX.length);
}

/**
 * Resolve the suite scope claimed before GitHub merged.
 * A successful step on the successful PR Ready job is the claim that exists
 * at merge time. A successful job of the same name still counts, for a queue
 * run that started before that step existed. More than one successful claim
 * of either kind, or a disagreement, is not a claim. A missing or non-array
 * step list is not a step claim; without a matching job claim the proof
 * falls back.
 * @param {Array<{ name?: string, status?: string, conclusion?: string, steps?: unknown }>} jobs
 */
export function resolveMergeSuiteScope(jobs) {
  const jobScopes = [];
  const stepScopes = [];
  for (const job of jobs ?? []) {
    const jobScope = successfulScopeName(
      job?.name,
      job?.status,
      job?.conclusion
    );
    if (jobScope) jobScopes.push(jobScope);
    if (!isSuccessfulPrReady(job) || !Array.isArray(job.steps)) continue;
    for (const step of job.steps) {
      const stepScope = successfulScopeName(
        step?.name,
        step?.status,
        step?.conclusion
      );
      if (stepScope) stepScopes.push(stepScope);
    }
  }
  if (jobScopes.length > 1 || stepScopes.length > 1) return null;
  const scopes = [...jobScopes, ...stepScopes];
  if (scopes.length === 0 || scopes.some(scope => scope !== scopes[0]))
    return null;
  return scopes[0];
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

/**
 * Exact merge-group PR Ready proof that may authorize main to skip duplicate lanes.
 * PR Ready checks the selected lanes and records the suite claim as its last
 * step, so the claim exists before GitHub merges. A listed advisory job that
 * is still running does not void the proof, and it neither files nor closes
 * a repair issue. Main does not wait. The queue run reports that lane after
 * it finishes: a failure files one issue, and a pass resolves the open one.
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
