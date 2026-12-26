import type Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';
import {
  assertOriginalCheckoutProof,
  readOriginalCheckoutDecline,
  readOriginalCheckoutPaymentProgress,
  readOriginalCheckoutProof,
} from '../../e2e/helpers/original-checkout-proof';

const expected = {
  sessionId: 'cs_test_original',
  appUserId: 'app-user',
  customerId: 'cus_original',
  priceId: 'price_pro',
  runId: 'run-original',
};

function proof() {
  const session: Partial<Stripe.Checkout.Session> = {
    id: expected.sessionId,
    object: 'checkout.session',
    livemode: false,
    mode: 'subscription',
    status: 'complete',
    payment_status: 'paid',
    customer: expected.customerId,
    subscription: 'sub_original',
    amount_total: 2000,
    amount_subtotal: 2000,
    currency: 'usd',
    metadata: { clerk_user_id: expected.appUserId, run_id: expected.runId },
  };
  const invoice: Partial<Stripe.Invoice> = {
    id: 'in_original',
    livemode: false,
    customer: expected.customerId,
    status: 'paid',
    amount_paid: 2000,
    currency: 'usd',
  };
  return {
    session: session as Stripe.Checkout.Session,
    event: {
      id: 'evt_provider_original',
      object: 'event',
      type: 'checkout.session.completed',
      livemode: false,
      data: { object: structuredClone(session) },
    } as Stripe.CheckoutSessionCompletedEvent,
    subscription: {
      id: 'sub_original',
      livemode: false,
      status: 'active',
      customer: expected.customerId,
      latest_invoice: 'in_original',
      items: { data: [{ price: { id: expected.priceId }, quantity: 1 }] },
    } as Stripe.Subscription,
    invoice: invoice as Stripe.Invoice,
  };
}

describe('original hosted Checkout proof', () => {
  it('accepts only the same completed Session, provider event, subscription and paid invoice', () => {
    expect(assertOriginalCheckoutProof(proof(), expected)).toMatchObject({
      sessionId: expected.sessionId,
      subscriptionId: 'sub_original',
      eventId: 'evt_provider_original',
      invoiceId: 'in_original',
    });
  });

  it('rejects the former simulator: original Session still open with a completed event-shaped copy', () => {
    const candidate = proof();
    candidate.session.status = 'open';
    candidate.session.payment_status = 'unpaid';
    candidate.session.subscription = null;
    expect(() => assertOriginalCheckoutProof(candidate, expected)).toThrow(
      /original.*complete.*paid/i
    );
  });

  for (const [label, mutate] of [
    [
      'different Session',
      (p: ReturnType<typeof proof>) => {
        p.session.id = 'cs_test_elsewhere';
      },
    ],
    [
      'live Session',
      (p: ReturnType<typeof proof>) => {
        p.session.livemode = true;
      },
    ],
    [
      'wrong actor',
      (p: ReturnType<typeof proof>) => {
        p.session.metadata!.clerk_user_id = 'other-user';
      },
    ],
    [
      'wrong run',
      (p: ReturnType<typeof proof>) => {
        p.session.metadata!.run_id = 'other-run';
      },
    ],
    [
      'wrong customer',
      (p: ReturnType<typeof proof>) => {
        p.session.customer = 'cus_other';
      },
    ],
    [
      'synthetic event',
      (p: ReturnType<typeof proof>) => {
        p.event.id = 'evt_jovie_e2e_123';
      },
    ],
    [
      'different event Session',
      (p: ReturnType<typeof proof>) => {
        p.event.data.object.id = 'cs_test_elsewhere';
      },
    ],
    [
      'different event subscription',
      (p: ReturnType<typeof proof>) => {
        p.event.data.object.subscription = 'sub_elsewhere';
      },
    ],
    [
      'unpaid event',
      (p: ReturnType<typeof proof>) => {
        p.event.data.object.payment_status = 'unpaid';
      },
    ],
    [
      'different subscription',
      (p: ReturnType<typeof proof>) => {
        p.subscription.id = 'sub_elsewhere';
      },
    ],
    [
      'different price',
      (p: ReturnType<typeof proof>) => {
        p.subscription.items.data[0].price.id = 'price_elsewhere';
      },
    ],
    [
      'unpaid invoice',
      (p: ReturnType<typeof proof>) => {
        p.invoice.status = 'open';
      },
    ],
    [
      'different invoice',
      (p: ReturnType<typeof proof>) => {
        p.invoice.id = 'in_elsewhere';
      },
    ],
  ] as const) {
    it(`rejects ${label}`, () => {
      const candidate = proof();
      mutate(candidate);
      expect(() => assertOriginalCheckoutProof(candidate, expected)).toThrow();
    });
  }

  it('retrieves the provider event instead of manufacturing one when the event is absent', async () => {
    const candidate = proof();
    const stripe = {
      checkout: {
        sessions: { retrieve: vi.fn().mockResolvedValue(candidate.session) },
      },
      events: {
        list: vi.fn().mockResolvedValue({ data: [], has_more: false }),
      },
      subscriptions: {
        retrieve: vi.fn().mockResolvedValue(candidate.subscription),
      },
      invoices: { retrieve: vi.fn().mockResolvedValue(candidate.invoice) },
    };
    await expect(
      readOriginalCheckoutProof(stripe as unknown as Stripe, expected)
    ).rejects.toThrow(/provider.*checkout.session.completed.*not found/i);
    expect(stripe.events.list).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'checkout.session.completed',
        limit: 100,
      }),
      expect.objectContaining({ maxNetworkRetries: 0 })
    );
    expect(stripe.subscriptions.retrieve).not.toHaveBeenCalled();
  });
});

describe('original hosted Checkout decline', () => {
  it.each([
    ['original', {}, true],
    ['another customer', { customer: 'cus_other' }, false],
    ['before Checkout opened', { created: 99 }, false],
    ['live attempt', { livemode: true }, false],
    ['different amount', { amount: 1500 }, false],
    [
      'different error',
      { last_payment_error: { code: 'incorrect_cvc' } },
      false,
    ],
  ] as const)(
    'checks the provider decline for %s',
    async (_, override, match) => {
      const session = {
        ...proof().session,
        created: 100,
        status: 'open',
        payment_status: 'unpaid',
        subscription: null,
      } as const;
      const list = vi.fn().mockResolvedValue({
        data: [
          {
            livemode: false,
            customer: expected.customerId,
            created: 101,
            amount: session.amount_total,
            currency: session.currency,
            status: 'requires_payment_method',
            last_payment_error: { code: 'card_declined' },
            ...override,
          },
        ],
      });
      const stripe = { paymentIntents: { list } } as unknown as Stripe;
      await expect(readOriginalCheckoutDecline(stripe, session)).resolves.toBe(
        match
      );
      expect(list).toHaveBeenCalledWith(
        { customer: expected.customerId, created: { gte: 100 }, limit: 10 },
        { timeout: 5000, maxNetworkRetries: 0 }
      );
    }
  );
});

describe('original hosted Checkout timeout diagnostics', () => {
  it('reports payment status and only matching attempts for the original run', async () => {
    const session = { ...proof().session, created: 100 };
    const attempt = {
      livemode: false,
      customer: expected.customerId,
      created: 101,
      amount: session.amount_total,
      currency: session.currency,
    };
    const retrieve = vi.fn().mockResolvedValue(session);
    const list = vi.fn().mockResolvedValue({
      data: [
        { ...attempt, status: 'succeeded' },
        { ...attempt, customer: 'cus_other', status: 'requires_action' },
        { ...attempt, amount: 600, status: 'requires_payment_method' },
      ],
    });
    const stripe = {
      checkout: { sessions: { retrieve } },
      paymentIntents: { list },
    } as unknown as Stripe;
    await expect(
      readOriginalCheckoutPaymentProgress(stripe, expected)
    ).resolves.toEqual({
      session: 'complete',
      payment: 'paid',
      attempts: 1,
      needsAction: false,
      needsPaymentMethod: false,
      succeeded: true,
    });
    expect(list).toHaveBeenCalledWith(
      { customer: expected.customerId, created: { gte: 100 }, limit: 10 },
      { timeout: 5000, maxNetworkRetries: 0 }
    );
  });

  it('stops before reading payment attempts when the Session belongs to another run', async () => {
    const session = proof().session;
    session.metadata = { ...session.metadata, run_id: 'other-run' };
    const list = vi.fn();
    const stripe = {
      checkout: { sessions: { retrieve: vi.fn().mockResolvedValue(session) } },
      paymentIntents: { list },
    } as unknown as Stripe;
    await expect(
      readOriginalCheckoutPaymentProgress(stripe, expected)
    ).rejects.toThrow(/ownership mismatch/);
    expect(list).not.toHaveBeenCalled();
  });

  it('preserves Session state if the payment attempt lookup is unavailable', async () => {
    const session = {
      ...proof().session,
      status: 'open',
      payment_status: 'unpaid',
    };
    const stripe = {
      checkout: { sessions: { retrieve: vi.fn().mockResolvedValue(session) } },
      paymentIntents: { list: vi.fn().mockRejectedValue(new Error('timeout')) },
    } as unknown as Stripe;
    await expect(
      readOriginalCheckoutPaymentProgress(stripe, expected)
    ).resolves.toEqual({
      session: 'open',
      payment: 'unpaid',
      attempts: null,
      needsAction: null,
      needsPaymentMethod: null,
      succeeded: null,
    });
  });
});
