import { STORYBOOK_PR_STEPS } from './source-validation-migration-constants.test-support.mjs';

/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Job} Job */
/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Workflow} Workflow */

const UI = " && steps.scope.outputs.ui == 'true'";
const UI_OR_STORYBOOK =
  " && (steps.scope.outputs.ui == 'true' || steps.storybook.outputs.specs != '')";

/**
 * A pull request that only selects a queue Storybook spec also runs it
 * (JOV-14474). The browser setup and the Storybook steps may drop to the wider
 * condition; the WCAG gate and every other step keep theirs.
 *
 * @param {Job} job
 * @param {Job} actual
 * @returns {Job}
 */
function widen(job, actual) {
  const current = new Map(
    (actual.steps ?? []).map(step => [step.name, step.if])
  );
  return {
    ...job,
    steps: job.steps.map(step => {
      const wider = STORYBOOK_PR_STEPS.includes(step.name)
        ? step.if?.replace(UI, '')
        : step.uses?.startsWith('./.github/actions/setup-')
          ? step.if?.replace(UI, UI_OR_STORYBOOK)
          : undefined;
      return wider && current.get(step.name) === wider
        ? { ...step, if: wider }
        : step;
    }),
  };
}

/** @param {Workflow} baseline @param {Workflow} current */
export function storybookSetupJobs(baseline, current) {
  return Object.entries(baseline.jobs).map(
    ([id, job]) =>
      /** @type {[string, Job]} */ ([
        id,
        id === 'a11y' ? widen(job, current.jobs[id]) : job,
      ])
  );
}
