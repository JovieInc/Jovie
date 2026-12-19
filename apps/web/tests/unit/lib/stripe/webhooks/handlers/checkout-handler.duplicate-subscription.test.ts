/**
 * Two checkout sessions opened before either completed both become live
 * subscriptions: the session guard is check-then-act. Checkout completion
 * keeps the earliest live plan subscription and cancels the other one, in
 * whichever order Stripe delivers the two events (billing-lifecycle TLA-ts
 * model).
 */
import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  retrieve: vi.fn(),
  list: vi.fn(),
  cancel: vi.fn(),
  update: vi.fn(),
  captureCriticalError: vi.fn(),
  slack: vi.fn(),
}));

vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    subscriptions: {
      retrieve: mocks.retrieve,
      list: mocks.list,
      cancel: mocks.cancel,
    },
  },
}));
vi.mock('@/lib/stripe/customer-sync', () => ({
  updateUserBillingStatus: mocks.update,
}));
vi.mock('@/lib/stripe/config', () => ({
  getPlanFromPriceId: (id: string) => (id === 'price_pro' ? 'pro' : null),
}));
vi.mock('@/lib/stripe/webhooks/utils', () => ({
  getUserIdFromStripeCustomer: vi.fn(),
  invalidateBillingCache: vi.fn(),
  isActiveSubscription: (status: string) =>
    status === 'active' || status === 'trialing',
  getCustomerId: (customer: string | { id: string } | null) =>
    typeof customer === 'string' ? customer : (customer?.id ?? null),
}));
vi.mock('@/lib/stripe/webhooks/post-activation', () => ({
  canCompleteIdempotentPostEffects: () => true,
  runActiveSubscriptionPostEffects: vi.fn(),
}));
vi.mock('@/lib/notifications/providers/slack', () => ({
  sendSlackMessage: mocks.slack,
}));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mocks.captureCriticalError,
  logFallback: vi.fn(),
  captureError: vi.fn(),
}));

import { CheckoutSessionHandler } from '@/lib/stripe/webhooks/handlers/checkout-handler';

function subscription(id: string, created: number): Stripe.Subscription {
  return {
    id,
    object: 'subscription',
    status: 'active',
    created,
    customer: 'cus_racer',
    metadata: { clerk_user_id: 'user_racer' },
    items: {
      data: [
        {
          price: { id: 'price_pro' },
          current_period_start: created,
          current_period_end: created + 2_592_000,
        },
      ],
    },
  } as unknown as Stripe.Subscription;
}

const first = subscription('sub_first', 1_766_000_000);
const second = subscription('sub_second', 1_766_000_030);

function completed(sub: Stripe.Subscription) {
  const event = {
    id: `evt_${sub.id}`,
    type: 'checkout.session.completed',
    created: sub.created,
    data: {
      object: {
        id: `cs_${sub.id}`,
        object: 'checkout.session',
        customer: 'cus_racer',
        subscription: sub.id,
        metadata: { clerk_user_id: 'user_racer' },
      },
    },
  } as unknown as Stripe.Event;
  return {
    event,
    stripeEventId: event.id,
    stripeEventTimestamp: new Date(sub.created * 1000),
  };
}

describe('checkout completion with a second live subscription', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.retrieve.mockImplementation(async (id: string) =>
      id === first.id ? first : second
    );
    mocks.list.mockResolvedValue({ data: [second, first], has_more: false });
    mocks.cancel.mockResolvedValue({ status: 'canceled' });
    mocks.update.mockResolvedValue({ success: true, appUserId: 'app_racer' });
    mocks.slack.mockResolvedValue({ status: 'sent' });
  });

  it('cancels the later subscription with a keyed cancel and flags it for refund', async () => {
    const result = await new CheckoutSessionHandler().handle(completed(second));

    expect(mocks.cancel).toHaveBeenCalledExactlyOnceWith(
      'sub_second',
      {},
      {
        idempotencyKey: 'subscription-cancel:duplicate-subscription:sub_second',
      }
    );
    expect(result).toMatchObject({ success: true, skipped: true });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.captureCriticalError).toHaveBeenCalledWith(
      expect.stringContaining('return its payment'),
      expect.any(Error),
      expect.objectContaining({
        canceledSubscriptionId: 'sub_second',
        keptSubscriptionId: 'sub_first',
      })
    );
  });

  it('keeps the earliest subscription even when its event arrives last', async () => {
    const result = await new CheckoutSessionHandler().handle(completed(first));

    expect(mocks.cancel).not.toHaveBeenCalled();
    expect(result.success).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        isPro: true,
        stripeSubscriptionId: 'sub_first',
      })
    );
  });

  it('throws so Stripe retries when the duplicate cannot be cancelled', async () => {
    mocks.cancel.mockRejectedValueOnce(new Error('stripe timeout'));
    await expect(
      new CheckoutSessionHandler().handle(completed(second))
    ).rejects.toThrow('stripe timeout');
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('activates normally when the customer has one subscription', async () => {
    mocks.list.mockResolvedValue({ data: [first], has_more: false });
    await new CheckoutSessionHandler().handle(completed(first));
    expect(mocks.cancel).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalled();
  });
});
