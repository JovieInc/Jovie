// JOV-13120: evaluate verified flip evidence for the three worker-count lanes.
import { LEDGER_SCHEMA, loadLedger, wilson95 } from './flake-ledger.mjs';

const WORKER_FLIP_THRESHOLD = 0.02;
const REVERT_WORKER_COUNT = 2;
const CI_WORKFLOW = '.github/workflows/ci.yml';

const WORKER_JOBS = {
  'ci-fast-structural-python': /^job:ci-fast \(structural python\)$/,
  'ci-storybook-surfaces':
    /^job:Storybook Surface Matrix \(combined\) \([1-6]\)$/,
  'ci-blog-content': /^job:Blog Content Qualification$/,
};

/**
 * @typedef {Partial<Record<keyof typeof WORKER_JOBS, readonly number[]>>} LaneRuns
 */

/**
 * Evaluate one ledger window. Each supplied cohort is the complete list of
 * eligible run IDs whose worker-count lane ran in that window and under the
 * rollout. The caller must omit lanes for which that coverage is unknown.
 * The Storybook certification matrix member does not use the worker count.
 *
 * @param {Parameters<typeof loadLedger>[0]} ledger
 * @param {LaneRuns} [completedRunIdsByLane]
 * @param {{ now?: number }} [options]
 */
export function planCiWorkerRevert(
  ledger,
  completedRunIdsByLane = {},
  options = {}
) {
  if (ledger?.schemaVersion !== LEDGER_SCHEMA) return [];

  const { flips, bulk, runs } = loadLedger(ledger, options);
  const recorded = new Set(runs.map(run => run.runId));
  const bulkRunIds = new Set(bulk.map(run => run.runId));

  return Object.entries(WORKER_JOBS).flatMap(([lane, subject]) => {
    const ids =
      completedRunIdsByLane[/** @type {keyof typeof WORKER_JOBS} */ (lane)];
    if (
      !Array.isArray(ids) ||
      ids.length === 0 ||
      !ids.every(id => recorded.has(id))
    ) {
      return [];
    }

    const completed = new Set(ids);
    const verifiedFlips = new Set(
      flips
        .filter(
          flip =>
            flip.kind === 'test' &&
            flip.workflowPath === CI_WORKFLOW &&
            subject.test(flip.subject) &&
            completed.has(flip.runId) &&
            !bulkRunIds.has(flip.runId)
        )
        .map(flip => flip.runId)
    ).size;
    const n = completed.size;
    const rate = verifiedFlips / n;
    if (rate <= WORKER_FLIP_THRESHOLD) return [];

    return [
      {
        lane,
        workers: REVERT_WORKER_COUNT,
        verifiedFlips,
        n,
        rate,
        ci95: wilson95(verifiedFlips, n),
      },
    ];
  });
}
