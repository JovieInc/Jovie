/**
 * A subscription-keyed downgrade must not revoke access that another live
 * subscription of the same customer still pays for. Found by a TLA-ts model of
 * Stripe webhook ordering, invariant noPaidLockout (JOV-17550).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { updateUserBillingStatus } from '@/lib/stripe/customer-sync';

const { mockDbSelect, mockApply, mockList } = vi.hoisted(() => ({
  mockDbSelect: vi.fn(),
  mockApply: vi.fn(),
  mockList: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: { select: mockDbSelect } }));
vi.mock('@/lib/db/billing-status', () => ({
  applyBillingUpdateWithAudit: mockApply,
}));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: vi.fn(),
  captureWarning: vi.fn(),
  logFallback: vi.fn(),
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: { subscriptions: { list: mockList } },
  getOrCreateCustomer: vi.fn(),
}));
vi.mock('@/lib/stripe/config', () => ({
  getPlanFromPriceId: (id: string) =>
    ({ price_pro: 'pro', price_max: 'max' })[id] ?? null,
}));

const userRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'user-app-id',
  isPro: true,
  plan: 'pro',
  stripeCustomerId: 'cus_two_subs',
  stripeSubscriptionId: 'sub_A',
  stripePriceId: 'price_pro',
  billingVersion: 3,
  lastBillingEventAt: new Date('2026-12-01T00:00:00Z'),
  ...overrides,
});

function returnUser(row: Record<string, unknown>) {
  mockDbSelect.mockReturnValue({
    from: () => ({ where: () => ({ limit: () => Promise.resolve([row]) }) }),
  });
}

const sub = (id: string, status: string, priceId: string, created: number) => ({
  id,
  status,
  created,
  customer: 'cus_two_subs',
  items: { data: [{ price: { id: priceId } }] },
});

const downgradeA = {
  clerkUserId: 'user-app-id',
  isPro: false as const,
  stripeCustomerId: 'cus_two_subs',
  stripeSubscriptionId: null,
  expectedSubscriptionId: 'sub_A',
  stripePriceId: null,
  stripeEventId: 'evt_A_deleted',
  stripeEventTimestamp: new Date('2026-12-10T00:00:00Z'),
  eventType: 'subscription_deleted' as const,
  source: 'webhook' as const,
};

describe('updateUserBillingStatus - retained by another live subscription', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApply.mockImplementation(
      async (input: { userId: string; expectedBillingVersion: number }) => ({
        appUserId: input.userId,
        billingVersion: input.expectedBillingVersion + 1,
        deduplicated: false,
      })
    );
  });

  it('grants from the live subscription instead of downgrading', async () => {
    returnUser(userRow());
    mockList.mockResolvedValue({
      data: [
        sub('sub_A', 'canceled', 'price_pro', 100),
        sub('sub_B', 'active', 'price_max', 200),
      ],
    });

    const result = await updateUserBillingStatus(downgradeA);

    expect(mockList).toHaveBeenCalledWith({
      customer: 'cus_two_subs',
      status: 'all',
      limit: 100,
    });
    expect(result).toMatchObject({
      success: true,
      skipped: true,
      skipReason: 'retained_by_live_subscription',
      appUserId: 'user-app-id',
    });
    expect(mockApply).toHaveBeenCalledTimes(1);
    const write = mockApply.mock.calls[0][0];
    expect(write).toMatchObject({
      isPro: true,
      plan: 'max',
      stripeSubscriptionId: 'sub_B',
      stripePriceId: 'price_max',
      eventType: 'subscription_updated',
      lastBillingEventAt: downgradeA.stripeEventTimestamp,
      metadata: expect.objectContaining({
        reason: 'retained_by_live_subscription',
        endedSubscriptionId: 'sub_A',
        suppressedDowngradeEventId: 'evt_A_deleted',
      }),
    });
    // Not keyed by the downgrade event: a redelivery re-reads Stripe instead
    // of looking like an applied downgrade whose churn side effects may run.
    expect(write.stripeEventId).toBeUndefined();
  });

  it('heals a user already downgraded to no subscription id', async () => {
    returnUser(
      userRow({ isPro: false, plan: 'free', stripeSubscriptionId: null })
    );
    mockList.mockResolvedValue({
      data: [sub('sub_B', 'trialing', 'price_pro', 200)],
    });

    const result = await updateUserBillingStatus(downgradeA);

    expect(result.skipReason).toBe('retained_by_live_subscription');
    expect(mockApply.mock.calls[0][0]).toMatchObject({
      isPro: true,
      stripeSubscriptionId: 'sub_B',
    });
  });

  it('downgrades when no other subscription grants a plan', async () => {
    returnUser(userRow());
    mockList.mockResolvedValue({
      data: [
        sub('sub_A', 'canceled', 'price_pro', 100),
        sub('sub_old', 'past_due', 'price_pro', 50),
        sub('sub_addon', 'active', 'price_unmapped', 300),
      ],
    });

    const result = await updateUserBillingStatus(downgradeA);

    expect(result.skipped).toBe(false);
    expect(mockApply.mock.calls[0][0]).toMatchObject({
      isPro: false,
      stripeSubscriptionId: null,
      stripeEventId: 'evt_A_deleted',
      eventType: 'subscription_deleted',
    });
  });

  it('fails without revoking access when Stripe cannot be read', async () => {
    returnUser(userRow());
    mockList.mockRejectedValue(new Error('stripe unavailable'));

    const result = await updateUserBillingStatus(downgradeA);

    expect(result.success).toBe(false);
    expect(mockApply).not.toHaveBeenCalled();
  });

  it('does not read Stripe for an unkeyed or stale downgrade', async () => {
    returnUser(userRow());
    await updateUserBillingStatus({
      ...downgradeA,
      expectedSubscriptionId: undefined,
    });
    await updateUserBillingStatus({
      ...downgradeA,
      stripeEventTimestamp: new Date('2026-11-01T00:00:00Z'),
    });
    expect(mockList).not.toHaveBeenCalled();
  });
});
