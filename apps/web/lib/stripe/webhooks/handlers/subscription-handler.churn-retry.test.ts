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
  const event = {
    id: 'evt_deletion',
    type: 'customer.subscription.deleted',
    created,
    data: {
      object: {
        id: 'sub_deleted',
        status: 'canceled',
        customer: 'cus_deleted',
        metadata: { clerk_user_id: 'legacy_user' },
      },
    },
  } as Stripe.Event;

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
