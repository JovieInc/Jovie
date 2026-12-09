import type Stripe from 'stripe';
import { expect, it, vi } from 'vitest';

import { ChargeHandler } from './charge-handler';

const mocks = vi.hoisted(() => ({
  invalidateBillingCache: vi.fn(),
  updateUserBillingStatus: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: { select: vi.fn() } }));
vi.mock('@/lib/redis', () => ({ getRedis: vi.fn(() => null) }));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: vi.fn(),
  logFallback: vi.fn(),
}));
vi.mock('@/lib/notifications/providers/slack', () => ({
  sendSlackMessage: vi.fn().mockResolvedValue({ status: 'sent' }),
}));
vi.mock('@/lib/referrals/service', () => ({
  expireReferralOnChurn: vi.fn(),
  reverseReferralCommission: vi.fn(),
}));
vi.mock('@/lib/stripe/customer-sync', () => ({
  updateUserBillingStatus: mocks.updateUserBillingStatus,
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    subscriptions: {
      retrieve: vi.fn().mockResolvedValue({
        id: 'sub_current',
        status: 'active',
        customer: 'cus_refunded',
        latest_invoice: 'in_current',
        metadata: { clerk_user_id: 'legacy_user' },
      }),
      cancel: vi.fn().mockResolvedValue({ status: 'canceled' }),
    },
  },
}));
vi.mock('../utils', async importOriginal => ({
  ...(await importOriginal<typeof import('../utils')>()),
  invalidateBillingCache: mocks.invalidateBillingCache,
}));

it('rejects a refund downgrade without a canonical app user ID', async () => {
  mocks.updateUserBillingStatus.mockResolvedValueOnce({ success: true });
  const created = 1_700_000_000;
  const event = {
    id: 'evt_refund',
    type: 'charge.refunded',
    created,
    data: {
      object: {
        id: 'ch_refunded',
        object: 'charge',
        refunded: true,
        amount: 1900,
        amount_refunded: 1900,
        invoice: {
          id: 'in_current',
          object: 'invoice',
          parent: {
            subscription_details: { subscription: 'sub_current' },
          },
        },
      },
    },
  } as unknown as Stripe.Event;

  await expect(
    new ChargeHandler().handle({
      event,
      stripeEventId: event.id,
      stripeEventTimestamp: new Date(created * 1000),
    })
  ).rejects.toThrow('Billing update omitted canonical app user ID');
  expect(mocks.updateUserBillingStatus).toHaveBeenCalledWith(
    expect.objectContaining({
      clerkUserId: 'legacy_user',
      expectedSubscriptionId: 'sub_current',
      isPro: false,
    })
  );
  expect(mocks.invalidateBillingCache).not.toHaveBeenCalled();
});
