import { describe, expect, it } from 'vitest';
import {
  WARM_FIRST_DASHBOARD_BUDGET_MS,
  warmFirstDashboardOverBudget,
} from './first-dashboard-ratchet';

const reached = (durationMs: number) => ({ durationMs, outcome: 'reached' });

describe('warmFirstDashboardOverBudget', () => {
  it('passes a normal deploy', () => {
    expect(warmFirstDashboardOverBudget([reached(521), reached(725)])).toBe(
      null
    );
  });

  it('passes when only one warm load is slow', () => {
    expect(warmFirstDashboardOverBudget([reached(2_400), reached(600)])).toBe(
      null
    );
  });

  it('fails with the fastest duration when every warm load is over budget', () => {
    expect(warmFirstDashboardOverBudget([reached(1_400), reached(1_250)])).toBe(
      1_250
    );
  });

  it('holds the budget at exactly the limit', () => {
    const atLimit = WARM_FIRST_DASHBOARD_BUDGET_MS;
    expect(
      warmFirstDashboardOverBudget([reached(atLimit), reached(atLimit)])
    ).toBe(null);
    expect(
      warmFirstDashboardOverBudget([reached(atLimit + 1), reached(atLimit + 1)])
    ).toBe(atLimit + 1);
  });

  it('leaves missing, unreached or partial samples to the other checks', () => {
    expect(warmFirstDashboardOverBudget([reached(1_500)])).toBe(null);
    expect(warmFirstDashboardOverBudget([reached(1_500), null])).toBe(null);
    expect(
      warmFirstDashboardOverBudget([
        reached(1_500),
        { durationMs: 9_000, outcome: 'timeout' },
      ])
    ).toBe(null);
    expect(
      warmFirstDashboardOverBudget([reached(1_500), { outcome: 'reached' }])
    ).toBe(null);
  });
});
