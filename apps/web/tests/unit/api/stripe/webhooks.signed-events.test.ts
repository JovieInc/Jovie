import { NextRequest } from 'next/server';
import Stripe from 'stripe';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  getPost,
  mockConstructEvent,
  mockDbInsert,
  mockGetHandler,
  mockHandlerHandle,
  mockRetrieve,
  mockUpdateBilling,
  setSkipProcessing,
} from './webhooks.test-utils';

// Keep the database and handler boundary isolated, but verify the exact bytes
// with the same SDK as the server. The browser journey checks persisted effects.
const sdk = new Stripe('sk_test_local');
const created = 1_750_000_000;
const session = {
  id: 'cs_test_order',
  object: 'checkout.session',
  payment_status: 'paid',
  subscription: 'sub_order',
};
const subscription = {
  id: 'sub_order',
  object: 'subscription',
  status: 'active',
  items: { data: [{ price: { id: 'price_changed' } }] },
};

function delivery(
  type: Stripe.Event.Type,
  object: object,
  timestamp = created
) {
  const event = {
    id: 'evt_' + type.replaceAll('.', '_'),
    object: 'event',
    livemode: false,
    created: timestamp,
    type,
    data: { object },
  };
  const payload = JSON.stringify(event);
  const signature = sdk.webhooks.generateTestHeaderString({
    payload,
    secret: 'whsec_test',
  });
  return {
    event,
    async post(body = payload) {
      const post = await getPost();
      return post(
        new NextRequest('http://localhost/api/stripe/webhooks', {
          method: 'POST',
          body,
          headers: {
            'stripe-signature': signature,
            'content-type': 'application/json',
          },
        })
      );
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  setSkipProcessing(false);
  mockConstructEvent.mockImplementation((body, signature, secret) =>
    sdk.webhooks.constructEvent(body, signature, secret)
  );
  mockHandlerHandle.mockResolvedValue({ success: true });
  mockGetHandler.mockReturnValue({ handle: mockHandlerHandle });
});

const cases: [Stripe.Event.Type, object][] = [
  ['checkout.session.completed', session],
  [
    'invoice.payment_succeeded',
    { id: 'in_paid', object: 'invoice', status: 'paid' },
  ],
  [
    'invoice.payment_failed',
    { id: 'in_failed', object: 'invoice', status: 'open', attempt_count: 1 },
  ],
  ['customer.subscription.deleted', { ...subscription, status: 'canceled' }],
  ['charge.refunded', { id: 'ch_paid', object: 'charge', refunded: true }],
  ['customer.subscription.updated', subscription],
];

it.each(cases)(
  'verifies and dispatches the signed %s payload',
  async (type, object) => {
    const request = delivery(type, object);
    expect((await request.post()).status).toBe(200);
    expect(mockGetHandler).toHaveBeenCalledWith(type);
    expect(mockHandlerHandle).toHaveBeenCalledExactlyOnceWith({
      event: request.event,
      stripeEventId: request.event.id,
      stripeEventTimestamp: new Date(created * 1000),
    });
  }
);

it('rejects a changed payment before recording any event', async () => {
  const request = delivery('checkout.session.completed', session);
  expect(
    (
      await request.post(
        JSON.stringify(request.event).replace('paid', 'unpaid')
      )
    ).status
  ).toBe(400);
  expect(mockDbInsert).not.toHaveBeenCalled();
  expect(mockHandlerHandle).not.toHaveBeenCalled();
});

it('acknowledges a finished delivery without a second grant', async () => {
  const request = delivery('checkout.session.completed', session);
  expect((await request.post()).status).toBe(200);
  setSkipProcessing(true);
  expect((await request.post()).status).toBe(200);
  expect(mockHandlerHandle).toHaveBeenCalledOnce();
});

it('preserves provider ordering when an older update follows cancellation', async () => {
  const cancel = delivery(
    'customer.subscription.deleted',
    { ...subscription, status: 'canceled' },
    created + 60
  );
  const stale = delivery('customer.subscription.updated', subscription);
  expect((await cancel.post()).status).toBe(200);
  expect((await stale.post()).status).toBe(200);
  expect(
    mockHandlerHandle.mock.calls.map(
      ([context]) => context.stripeEventTimestamp
    )
  ).toEqual([new Date((created + 60) * 1000), new Date(created * 1000)]);
});

it('revokes the matching grant when Stripe still reports a past-due subscription', async () => {
  const { PaymentHandler } = await import(
    '@/lib/stripe/webhooks/handlers/payment-handler'
  );
  mockGetHandler.mockReturnValue(new PaymentHandler());
  mockRetrieve.mockResolvedValue({
    ...subscription,
    customer: 'cus_order',
    metadata: { clerk_user_id: 'owner' },
    status: 'past_due',
  });
  mockUpdateBilling.mockResolvedValue({ success: true, appUserId: 'owner' });
  const failed = delivery('invoice.payment_failed', {
    object: 'invoice',
    id: 'in_failed',
    attempt_count: 2,
    amount_due: 100,
    currency: 'usd',
    parent: { subscription_details: { subscription: subscription.id } },
  });
  expect((await failed.post()).status).toBe(200);
  expect(mockRetrieve).toHaveBeenCalledWith(subscription.id);
  expect(mockUpdateBilling).toHaveBeenCalledWith(
    expect.objectContaining({
      eventType: 'payment_failed',
      stripeEventId: failed.event.id,
      expectedSubscriptionId: subscription.id,
      isPro: false,
      stripeSubscriptionId: null,
    })
  );
});
