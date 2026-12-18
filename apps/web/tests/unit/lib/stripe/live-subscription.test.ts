import type Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/stripe/client', () => ({ stripe: {} }));
vi.mock('@/lib/stripe/config', () => ({
  getPlanFromPriceId: (id: string) =>
    ({ price_pro: 'pro', price_max: 'max', price_free: 'free' })[id] ?? null,
}));

import {
  findLiveGrantingSubscription,
  pickLiveGrantingSubscription,
} from '@/lib/stripe/live-subscription';

const sub = (id: string, status: string, priceIds: string[], created: number) =>
  ({
    id,
    status,
    created,
    items: { data: priceIds.map(priceId => ({ price: { id: priceId } })) },
  }) as unknown as Stripe.Subscription;

describe('pickLiveGrantingSubscription', () => {
  it('returns the newest live subscription with a paid plan', () => {
    const grant = pickLiveGrantingSubscription([
      sub('sub_pro', 'active', ['price_pro'], 100),
      sub('sub_max', 'trialing', ['price_addon', 'price_max'], 200),
    ]);
    expect(grant).toMatchObject({ priceId: 'price_max', plan: 'max' });
    expect(grant?.subscription.id).toBe('sub_max');
  });

  it('skips the excluded, ended, free and unmapped subscriptions', () => {
    expect(
      pickLiveGrantingSubscription(
        [
          sub('sub_ended_now', 'active', ['price_pro'], 400),
          sub('sub_canceled', 'canceled', ['price_pro'], 300),
          sub('sub_unpaid', 'unpaid', ['price_max'], 250),
          sub('sub_free', 'active', ['price_free'], 200),
          sub('sub_unmapped', 'active', ['price_unknown'], 100),
        ],
        'sub_ended_now'
      )
    ).toBeNull();
  });
});

describe('findLiveGrantingSubscription', () => {
  it('reads one page of the customer subscriptions', async () => {
    const list = vi.fn().mockResolvedValue({
      data: [sub('sub_live', 'active', ['price_pro'], 1)],
    });
    const grant = await findLiveGrantingSubscription('cus_1', {
      excludeSubscriptionId: 'sub_gone',
      stripe: { subscriptions: { list } } as never,
    });
    expect(list).toHaveBeenCalledWith({
      customer: 'cus_1',
      status: 'all',
      limit: 100,
    });
    expect(grant?.subscription.id).toBe('sub_live');
  });
});
