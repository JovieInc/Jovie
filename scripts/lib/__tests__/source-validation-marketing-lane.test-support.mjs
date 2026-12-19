import assert from 'node:assert/strict';

/**
 * JOV-17666: PR Ready records the marketing-lane wall time after every source
 * proof passed. The step is a metric, never a verdict, and its code comes from
 * main's sparse checkout. Strip it (and the three files it adds to that
 * checkout) so the rest of PR Ready still compares exactly against base.
 */
export const MARKETING_LANE_STEP = 'Record marketing-lane wall time';
export const MARKETING_LANE_SPARSE_PATHS = Object.freeze([
  'scripts/lib/marketing-lane-wall-time.mjs',
  'scripts/lib/marketing-fast-track.mjs',
  '.github/ci-harness/duration-ratchet.json',
]);

/**
 * @template {{ name?: string, if?: string, run?: string, with?: Record<string, unknown>, 'continue-on-error'?: unknown }} S
 * @param {{ steps: S[] }} ready
 */
export function assertMarketingLaneMetric(ready) {
  const steps = ready.steps.filter(step => step.name === MARKETING_LANE_STEP);
  assert.equal(steps.length, 1, MARKETING_LANE_STEP);
  const [step] = steps;
  assert.match(
    String(step.if),
    /^\$\{\{ success\(\) && github\.event_name == 'pull_request'/
  );
  assert.equal(step['continue-on-error'], undefined);
  assert.match(String(step.run), /trap '.*exit 0' EXIT/);
  assert.match(String(step.run), /record --surface pr --files/);
  const fleet = ready.steps.findIndex(
    item => item.name === 'Require fleet-rule evidence'
  );
  assert.ok(
    ready.steps.indexOf(step) < fleet,
    'metric precedes the fleet evidence wait'
  );
}

/**
 * Assert the PR Ready metric on the current workflow, then strip it from both
 * sides so the rest of PR Ready compares exactly against base.
 * @template {{ jobs: Record<string, any> }} W
 * @param {W} current
 * @param {W} baseline
 * @returns {{ current: W, baseline: W }}
 */
export function stripMarketingLaneMetric(current, baseline) {
  assertMarketingLaneMetric(current.jobs.ready);
  const strip = workflow => ({
    ...workflow,
    jobs: { ...workflow.jobs, ready: stripReady(workflow.jobs.ready) },
  });
  return { current: strip(current), baseline: strip(baseline) };
}

function stripReady(ready) {
  return {
    ...ready,
    steps: ready.steps
      .filter(step => step.name !== MARKETING_LANE_STEP)
      .map(step => {
        const sparse = step.with?.['sparse-checkout'];
        if (typeof sparse !== 'string') return step;
        const kept = sparse
          .split('\n')
          .filter(line => !MARKETING_LANE_SPARSE_PATHS.includes(line.trim()))
          .join('\n');
        return kept === sparse
          ? step
          : { ...step, with: { ...step.with, 'sparse-checkout': kept } };
      }),
  };
}
