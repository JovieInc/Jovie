import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ cancelSubscription: vi.fn() }));

vi.mock('@/lib/stripe/client', () => ({
  stripe: {},
  cancelSubscription: mocks.cancelSubscription,
}));

import {
  cancelCustomerSubscriptionsNow,
  cancelSubscriptionNow,
  scheduleOtherSubscriptionsCancel,
} from '@/lib/stripe/subscription-cancel';

const sub = (
  id: string,
  status: Stripe.Subscription.Status,
  cancelAtPeriodEnd = false
) =>
  ({
    id,
    status,
    cancel_at_period_end: cancelAtPeriodEnd,
  }) as Stripe.Subscription;

function client(subscriptions: Stripe.Subscription[]) {
  return {
    subscriptions: {
      list: vi.fn().mockResolvedValue({ data: subscriptions }),
      cancel: vi.fn().mockResolvedValue({ status: 'canceled' }),
    },
  };
}

describe('subscription-cancel', () => {
  beforeEach(() => vi.clearAllMocks());

  it('cancels with a purpose-scoped idempotency key and no refund options', async () => {
    const c = client([]);
    await cancelSubscriptionNow('sub_1', 'account-deleted', c as never);
    expect(c.subscriptions.cancel).toHaveBeenCalledExactlyOnceWith(
      'sub_1',
      {},
      { idempotencyKey: 'subscription-cancel:account-deleted:sub_1' }
    );
  });

  it('treats an already-canceled subscription as canceled', async () => {
    const c = client([]);
    c.subscriptions.cancel.mockRejectedValueOnce({
      code: 'resource_missing',
      message: 'No such subscription',
    });
    await expect(
      cancelSubscriptionNow('sub_1', 'charge-reversal', c as never)
    ).resolves.toBeUndefined();
  });

  it('rethrows any other Stripe failure', async () => {
    const c = client([]);
    c.subscriptions.cancel.mockRejectedValueOnce(new Error('stripe timeout'));
    await expect(
      cancelSubscriptionNow('sub_1', 'charge-reversal', c as never)
    ).rejects.toThrow('stripe timeout');
  });

  it('cancels every billable subscription of a customer, skipping ended ones', async () => {
    const c = client([
      sub('sub_active', 'active'),
      sub('sub_past_due', 'past_due'),
      sub('sub_done', 'canceled'),
      sub('sub_expired', 'incomplete_expired'),
    ]);
    const ids = await cancelCustomerSubscriptionsNow(
      'cus_1',
      'account-deleted',
      c as never
    );
    expect(ids).toEqual(['sub_active', 'sub_past_due']);
    expect(c.subscriptions.list).toHaveBeenCalledWith({
      customer: 'cus_1',
      status: 'all',
      limit: 100,
    });
    expect(c.subscriptions.cancel).toHaveBeenCalledTimes(2);
  });

  it('rejects a second subscription Stripe left renewing', async () => {
    const c = client([sub('sub_racer', 'active')]);
    mocks.cancelSubscription.mockResolvedValueOnce({
      cancel_at_period_end: false,
      cancel_at: 1781481600,
    });
    await expect(
      scheduleOtherSubscriptionsCancel('cus_1', 'sub_stored', c as never)
    ).rejects.toThrow();
  });
  it("schedules only the customer's other subscriptions that still renew", async () => {
    const c = client([
      sub('sub_stored', 'active'),
      sub('sub_racer', 'active'),
      sub('sub_ending', 'active', true),
    ]);
    mocks.cancelSubscription.mockResolvedValueOnce({
      cancel_at_period_end: true,
      cancel_at: 1781481600,
    });
    const ids = await scheduleOtherSubscriptionsCancel(
      'cus_1',
      'sub_stored',
      c as never
    );
    expect(ids).toEqual(['sub_racer']);
    expect(mocks.cancelSubscription).toHaveBeenCalledExactlyOnceWith(
      'sub_racer'
    );
  });
});
