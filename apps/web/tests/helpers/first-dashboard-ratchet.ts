/**
 * Ratchet for time to a fully loaded first dashboard (first-dashboard-ready/v1,
 * JOV-14411), applied to the warm Home loads the production auth smoke takes
 * after every deploy.
 *
 * When every warm load reaches the fully loaded state and even the fastest one
 * is over the budget, Home has got slower and the smoke fails. The budget is
 * about twice the warm median of the first 325 warm samples (521 ms, Nov 24 to
 * 28 2026) and above the slower run of every normal deploy (725 ms). Taking the
 * fastest of the samples keeps one slow instance from failing a deploy. A load
 * that never reaches the state is left to the smoke's other checks.
 */
export const WARM_FIRST_DASHBOARD_SAMPLES = 2;
export const WARM_FIRST_DASHBOARD_BUDGET_MS = 1_000;

export type FirstDashboardReceiptSample = {
  readonly durationMs?: number;
  readonly outcome?: string;
};

/** The fastest warm duration when it is over budget, otherwise null. */
export function warmFirstDashboardOverBudget(
  samples: ReadonlyArray<FirstDashboardReceiptSample | null>,
  budgetMs = WARM_FIRST_DASHBOARD_BUDGET_MS
): number | null {
  if (samples.length < WARM_FIRST_DASHBOARD_SAMPLES) return null;
  const durations: number[] = [];
  for (const sample of samples) {
    if (sample?.outcome !== 'reached') return null;
    if (typeof sample.durationMs !== 'number') return null;
    durations.push(sample.durationMs);
  }
  const fastest = Math.min(...durations);
  return fastest > budgetMs ? fastest : null;
}
