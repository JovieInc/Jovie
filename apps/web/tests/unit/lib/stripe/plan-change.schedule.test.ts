/**
 * Plan changes and an existing subscription schedule (billing-lifecycle
 * TLA-ts model): an immediate upgrade releases a pending downgrade schedule
 * first, and a scheduled downgrade keeps the phase in force now.
 */

import type Stripe from 'stripe';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  makeSubscriptionFields,
  mockStripeSubscriptionSchedules,
  mockStripeSubscriptions,
  PRICE_MAX_MONTHLY,
  PRICE_PRO_MONTHLY,
  PRICE_PRO_YEARLY,
  resetPlanChangeMocks,
} from './plan-change.test-utils';

const makeSubscription = (overrides: Record<string, unknown> = {}) =>
  makeSubscriptionFields(overrides) as unknown as Stripe.Subscription;

// Import after the harness above registers its mocks.
const { executePlanChange } = await import('@/lib/stripe/plan-change');

describe('executePlanChange() with an existing schedule', () => {
  beforeEach(() => {
    resetPlanChangeMocks();
  });

  it('releases a pending downgrade schedule before an immediate upgrade (billing-lifecycle model)', async () => {
    // Pro yearly with a scheduled switch to Pro monthly, then an upgrade to
    // Max: left attached, the schedule's next phase would move the customer
    // back down at the period boundary.
    const sub = makeSubscription({
      items: {
        data: [{ id: 'si_item_1', price: { id: PRICE_PRO_YEARLY } }],
      },
      schedule: 'sub_sched_pending',
    });
    mockStripeSubscriptions.retrieve.mockResolvedValue(sub);
    mockStripeSubscriptionSchedules.retrieve.mockResolvedValue({
      id: 'sub_sched_pending',
      status: 'active',
    });
    mockStripeSubscriptionSchedules.release.mockResolvedValue({});
    mockStripeSubscriptions.update.mockResolvedValue(makeSubscription());

    const result = await executePlanChange({
      subscriptionId: 'sub_123',
      newPriceId: PRICE_MAX_MONTHLY,
    });

    expect(result.success).toBe(true);
    expect(result.isScheduledChange).toBe(false);
    expect(mockStripeSubscriptionSchedules.release).toHaveBeenCalledWith(
      'sub_sched_pending'
    );
    expect(
      mockStripeSubscriptionSchedules.release.mock.invocationCallOrder[0]
    ).toBeLessThan(mockStripeSubscriptions.update.mock.invocationCallOrder[0]);
  });

  it('keeps the current phase, not the first, when an existing schedule has past phases', async () => {
    const sub = makeSubscription({
      items: {
        data: [{ id: 'si_item_1', price: { id: PRICE_MAX_MONTHLY } }],
      },
      schedule: 'sub_sched_old',
    });
    mockStripeSubscriptions.retrieve.mockResolvedValue(sub);
    const period = sub as unknown as {
      current_period_start: number;
      current_period_end: number;
    };
    const pastStart = period.current_period_start - 2_592_000;
    mockStripeSubscriptionSchedules.retrieve.mockResolvedValue({
      id: 'sub_sched_old',
      status: 'active',
      current_phase: {
        start_date: period.current_period_start,
        end_date: period.current_period_end,
      },
      phases: [
        {
          items: [{ price: PRICE_PRO_MONTHLY, quantity: 1 }],
          start_date: pastStart,
          end_date: period.current_period_start,
        },
        {
          items: [{ price: PRICE_MAX_MONTHLY, quantity: 1 }],
          start_date: period.current_period_start,
          end_date: period.current_period_end,
        },
      ],
    });
    mockStripeSubscriptionSchedules.update.mockResolvedValue({});

    const result = await executePlanChange({
      subscriptionId: 'sub_123',
      newPriceId: PRICE_PRO_MONTHLY,
    });

    expect(result.success).toBe(true);
    const phases =
      mockStripeSubscriptionSchedules.update.mock.calls[0][1].phases;
    expect(phases[0]).toMatchObject({
      start_date: period.current_period_start,
      items: [{ price: PRICE_MAX_MONTHLY, quantity: 1 }],
    });
  });
});
