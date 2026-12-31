import { storyEvidenceEligibility } from '../../scripts/lib/component-render-inputs.mjs';

export const STORYBOOK_A11Y_JOB_PREFIX = 'Storybook A11y Checks';

export function storybookA11yJobs(jobs) {
  return (jobs ?? []).filter(
    job =>
      typeof job?.name === 'string' &&
      job.name.startsWith(STORYBOOK_A11Y_JOB_PREFIX)
  );
}

/** True when a green workflow run actually executed Storybook axe for this release. */
export function a11yExecutionSatisfied({ jobs, changedFiles }) {
  const shards = storybookA11yJobs(jobs);
  if (shards.length === 0) return false;
  if (shards.every(job => job.conclusion === 'skipped')) return false;
  if (!storyEvidenceEligibility(changedFiles ?? []).visual) {
    return true;
  }
  return shards.some(job => job.conclusion === 'success');
}
