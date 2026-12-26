import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockUpdate } = vi.hoisted(() => ({ mockUpdate: vi.fn() }));

vi.mock('@/lib/stripe/webhooks/utils', () => ({
  invalidateBillingCache: vi.fn(),
}));
vi.mock('@/lib/stripe/client', () => ({ stripe: {} }));
vi.mock('@/lib/stripe/customer-sync', () => ({
  updateUserBillingStatus: mockUpdate,
}));
vi.mock('@/lib/stripe/config', () => ({
  getPlanFromPriceId: (id: string) =>
    ({ price_pro: 'pro', price_max: 'max' })[id] ?? null,
}));
vi.mock('@/lib/db/schema/auth', () => ({
  users: {
    id: 'id',
    billingVersion: 'billingVersion',
    isPro: 'isPro',
    stripeCustomerId: 'stripeCustomerId',
    deletedAt: 'deletedAt',
  },
}));

import {
  MAX_SWEEP_PAGES,
  sweepLiveSubscriptionsWithoutAccess,
} from '@/lib/billing/reconciliation/live-subscription-sweep';

const sub = (id: string, customer: string, priceId: string, created = 1) =>
  ({
    id,
    customer,
    status: 'active',
    created,
    items: { data: [{ price: { id: priceId } }] },
  }) as unknown as Stripe.Subscription;

function dbReturning(rows: unknown[]) {
  const where = vi.fn().mockResolvedValue(rows);
  return {
    db: { select: () => ({ from: () => ({ where }) }) } as never,
    where,
  };
}

describe('sweepLiveSubscriptionsWithoutAccess', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockResolvedValue({ success: true });
  });

  it('grants the newest live plan to a paying customer left on Free', async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce({
        data: [
          sub('sub_old', 'cus_locked', 'price_pro', 1),
          sub('sub_new', 'cus_locked', 'price_max', 2),
          sub('sub_unmapped', 'cus_other', 'price_unknown'),
        ],
        has_more: false,
      })
      .mockResolvedValueOnce({ data: [], has_more: false });
    const { db, where } = dbReturning([
      { id: 'user_locked', billingVersion: 7, stripeCustomerId: 'cus_locked' },
    ]);

    const result = await sweepLiveSubscriptionsWithoutAccess(db, {
      subscriptions: { list },
    } as never);

    expect(list.mock.calls.map(([params]) => params.status)).toEqual([
      'active',
      'trialing',
    ]);
    expect(where).toHaveBeenCalledTimes(1);
    expect(mockUpdate).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        clerkUserId: 'user_locked',
        repairFreeAccount: { id: 'user_locked', billingVersion: 7 },
        stripeEventId: 'repair:sub_new:7',
        isPro: true,
        plan: 'max',
        stripeSubscriptionId: 'sub_new',
        stripePriceId: 'price_max',
        eventType: 'reconciliation_fix',
        source: 'reconciliation',
      })
    );
    expect(result).toMatchObject({
      subscriptionsChecked: 3,
      fixed: 1,
      errors: [],
      truncated: false,
    });
  });

  it('reports a failed grant instead of dropping it', async () => {
    mockUpdate.mockResolvedValue({ success: false, error: 'lock conflict' });
    const list = vi
      .fn()
      .mockResolvedValueOnce({
        data: [sub('sub_live', 'cus_locked', 'price_pro')],
        has_more: false,
      })
      .mockResolvedValueOnce({ data: [], has_more: false });
    const { db } = dbReturning([
      { id: 'user_locked', billingVersion: 5, stripeCustomerId: 'cus_locked' },
    ]);

    const result = await sweepLiveSubscriptionsWithoutAccess(db, {
      subscriptions: { list },
    } as never);

    expect(result.fixed).toBe(0);
    expect(result.errors).toEqual([
      'Live subscription sub_live not granted to user user_locked: lock conflict',
    ]);
  });

  it('pages with starting_after and flags a truncated listing', async () => {
    const list = vi.fn(async (params: { status: string }) => ({
      data:
        params.status === 'active'
          ? [sub(`sub_${list.mock.calls.length}`, 'cus_x', 'price_pro')]
          : [],
      has_more: params.status === 'active',
    }));
    const { db } = dbReturning([]);

    const result = await sweepLiveSubscriptionsWithoutAccess(db, {
      subscriptions: { list },
    } as never);

    expect(result.truncated).toBe(true);
    expect(list).toHaveBeenCalledTimes(MAX_SWEEP_PAGES + 1);
    expect(list.mock.calls[1][0]).toMatchObject({ starting_after: 'sub_1' });
  });
});
