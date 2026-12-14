import type Stripe from 'stripe';
import { expect, it, vi } from 'vitest';
import {
  mockExpireReferralOnChurn,
  mockInvalidateBillingCache,
  mockNotifySlackCancellation,
  setupDefaultMocks,
} from '@/tests/unit/lib/stripe/webhooks/handlers/subscription-handler.test-utils';

const trackServerEvent = vi.hoisted(() => vi.fn());
vi.mock('@/lib/server-analytics', () => ({
  trackServerEvent,
  trackServerEventTx: vi.fn(),
}));

it('rejects subscription deletion when durable churn delivery fails', async () => {
  setupDefaultMocks();
  trackServerEvent.mockResolvedValueOnce({
    ok: false,
    error: 'event store unavailable',
  });
  const { SubscriptionHandler } = await import('./subscription-handler');
  const created = 1_700_000_000;
  const subscription: Pick<
    Stripe.Subscription,
    'id' | 'object' | 'status' | 'customer' | 'metadata'
  > = {
    id: 'sub_deleted',
    object: 'subscription',
    status: 'canceled',
    customer: 'cus_deleted',
    metadata: { clerk_user_id: 'legacy_user' },
  };
  const event: Stripe.CustomerSubscriptionDeletedEvent = {
    id: 'evt_deletion',
    object: 'event',
    type: 'customer.subscription.deleted',
    api_version: null,
    created,
    livemode: false,
    pending_webhooks: 1,
    request: null,
    data: { object: subscription as Stripe.Subscription },
  };

  await expect(
    new SubscriptionHandler().handle({
      event,
      stripeEventId: event.id,
      stripeEventTimestamp: new Date(created * 1000),
    })
  ).rejects.toThrow('Churn analytics delivery failed: event store unavailable');
  expect(mockExpireReferralOnChurn).not.toHaveBeenCalled();
  expect(mockNotifySlackCancellation).not.toHaveBeenCalled();
  expect(mockInvalidateBillingCache).not.toHaveBeenCalled();
});
