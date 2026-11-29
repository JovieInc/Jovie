// Merge-to-staging lead time for one staging generation (JOV-16161).
// The clock starts when the push CI run for the merged SHA is created (2 to 4s
// after the merge) and stops when the staging alias moves to that SHA's
// verified deployment. Pure functions; scripts/staging-lead-time.mjs does the reads.

export const SCHEMA = 'jovie-merge-to-staging/v1';
// Tim's goal (JOV-16161): merge to staging in under 10 minutes.
export const GOAL_MINUTES = 10;
// Regression alarm, set just above the slowest staged merge in the 40
// controller runs before this landed (51.7 min, 2026-11-29). Ratchet down
// toward the goal as faster runs come in; never raise it to silence a regression.
export const BUDGET_MINUTES = 55;

const ALIAS_JOB = /Alias verified preview to staging\.jov\.ie$/;
const ALIAS_STEP = 'Alias verified deployment';

/** Completion time of the staging alias step, or null when it never ran. */
export function stagedAt(jobs = []) {
  const job = jobs.find(j => ALIAS_JOB.test(j?.name ?? ''));
  const step = job?.steps?.find(s => s?.name === ALIAS_STEP);
  if (step?.conclusion !== 'success') return null;
  return Number.isFinite(Date.parse(step.completed_at))
    ? step.completed_at
    : null;
}

/**
 * Turn one finished staging generation into a sample and a verdict.
 * conclusion is what report-outcome reads: success resolves the repair issue,
 * failure files it, skip says nothing (the generation did not stage).
 */
export function measure({
  sha,
  outcome,
  mergedAt,
  jobs,
  goalMinutes = GOAL_MINUTES,
  budgetMinutes = BUDGET_MINUTES,
}) {
  const base = { schema: SCHEMA, sha, outcome, goalMinutes, budgetMinutes };
  if (outcome !== 'deployed')
    return {
      ...base,
      verdict: 'not-staged',
      conclusion: 'skip',
      detail: `Generation ${outcome || 'unknown'}; nothing to time.`,
    };
  const staged = stagedAt(jobs);
  const start = Date.parse(mergedAt);
  if (!staged || !Number.isFinite(start) || Date.parse(staged) < start)
    return {
      ...base,
      verdict: 'unmeasured',
      conclusion: 'failure',
      detail: `Staging deployed ${sha} but its merge-to-staging time could not be read (merge ${mergedAt || 'missing'}, alias ${staged || 'missing'}).`,
    };
  const minutes =
    Math.round(((Date.parse(staged) - start) / 60_000) * 10) / 10;
  const verdict =
    minutes <= goalMinutes
      ? 'within-goal'
      : minutes <= budgetMinutes
        ? 'within-budget'
        : 'over-budget';
  return {
    ...base,
    mergedAt,
    stagedAt: staged,
    minutes,
    verdict,
    conclusion: verdict === 'over-budget' ? 'failure' : 'success',
    detail: `Merge to staging took ${minutes} min for ${sha.slice(0, 7)} (goal ${goalMinutes}, budget ${budgetMinutes}).`,
  };
}
