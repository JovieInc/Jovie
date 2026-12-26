/**
 * Payment Handler Tests - Payment Succeeded
 *
 * Tests for invoice.payment_succeeded handling.
 */
vi.mock('@/lib/billing/subscription-conversion.server', () => ({
  recordTrialConversion: vi.fn(),
}));
const receipt = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/lib/email/subscription-receipt', () => ({
  sendSubscriptionReceipt: receipt,
}));
const mockTrackServerEvent = vi.hoisted(() =>
  vi.fn(async () => ({
    ok: true as const,
    eventId: 'server-event-1',
    deduplicated: false,
  }))
);

vi.mock('@/lib/server-analytics', () => ({
  trackServerEvent: mockTrackServerEvent,
  trackServerEventTx: vi.fn(async () => ({
    ok: true as const,
    eventId: 'server-event-1',
    deduplicated: false,
  })),
}));

import type Stripe from 'stripe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isStripeReconciliationRequiredError } from '@/lib/stripe/webhooks/reconciliation';

const {
  mockStripeSubscriptionsRetrieve,
  mockGetUserIdFromStripeCustomer,
  mockInvalidateBillingCache,
  mockUpdateUserBillingStatus,
  mockGetPlanFromPriceId,
  mockCaptureCriticalError,
  mockLogFallback,
} = vi.hoisted(() => ({
  mockStripeSubscriptionsRetrieve: vi.fn(),
  mockGetUserIdFromStripeCustomer: vi.fn(),
  mockInvalidateBillingCache: vi.fn(),
  mockUpdateUserBillingStatus: vi.fn(),
  mockGetPlanFromPriceId: vi.fn(),
  mockCaptureCriticalError: vi.fn(),
  mockLogFallback: vi.fn(),
}));

vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    subscriptions: {
      retrieve: mockStripeSubscriptionsRetrieve,
    },
  },
}));

vi.mock('@/lib/stripe/webhooks/utils', () => ({
  getUserIdFromStripeCustomer: mockGetUserIdFromStripeCustomer,
  invalidateBillingCache: mockInvalidateBillingCache,
  isActiveSubscription: (status: Stripe.Subscription.Status) =>
    status === 'active' || status === 'trialing',
  getCustomerId: (customer: string | { id: string } | null) => {
    if (!customer) return null;
    if (typeof customer === 'string') return customer;
    return customer.id;
  },
}));

vi.mock('@/lib/stripe/customer-sync', () => ({
  updateUserBillingStatus: mockUpdateUserBillingStatus,
}));

vi.mock('@/lib/stripe/config', () => ({
  getPlanFromPriceId: mockGetPlanFromPriceId,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mockCaptureCriticalError,
  captureWarning: vi.fn(),
  logFallback: mockLogFallback,
}));

import { PaymentHandler } from '@/lib/stripe/webhooks/handlers/payment-handler';
import type { WebhookContext } from '@/lib/stripe/webhooks/types';

describe('@critical PaymentHandler - payment succeeded', () => {
  let handler: PaymentHandler;

  beforeEach(() => {
    vi.clearAllMocks();
    handler = new PaymentHandler();

    mockGetPlanFromPriceId.mockReturnValue('standard');
    mockUpdateUserBillingStatus.mockResolvedValue({
      success: true,
      appUserId: 'app_user_test',
    });
    mockInvalidateBillingCache.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('processes payment succeeded with user ID in subscription metadata', async () => {
    const stripeEventTimestamp = new Date('2026-09-27T10:00:00.000Z');
    const mockSubscription = {
      id: 'sub_123',
      status: 'active',
      customer: 'cus_123',
      metadata: {
        clerk_user_id: 'user_abc123',
        acquisition_id: '7f5bb735-8e88-4d78-ae32-5228cc12a8bb',
        agent_intent_id: 'f3d8b4dc-e451-4af4-8cd3-5a64b27530a9',
        agent_channel: 'agent-handoff',
        agent_offer: 'artist-visibility-offer-contract-v1',
        agent_rail: 'ordinary-web-checkout',
        agent_decision_revision: 'decision-r4',
        agent_matrix_revision: 'matrix-r7',
      },
      items: { data: [{ price: { id: 'price_pro_monthly' } }] },
    } as unknown as Stripe.Subscription;

    mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);

    const context: WebhookContext = {
      event: {
        id: 'evt_payment_123',
        type: 'invoice.payment_succeeded',
        created: Math.floor(Date.now() / 1000),
        data: {
          object: {
            id: 'in_123',
            customer: 'cus_123',
            subscription: 'sub_123',
            amount_due: 19900,
            livemode: true,
            amount_paid: 19900,
            currency: 'usd',
            attempt_count: 1,
          } as unknown as Stripe.Invoice,
        },
      } as Stripe.Event,
      stripeEventId: 'evt_payment_123',
      stripeEventTimestamp,
    };

    const result = await handler.handle(context);

    expect(result.success).toBe(true);
    expect(receipt).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'in_123' }),
      mockSubscription,
      'app_user_test'
    );
    expect(result.skipped).toBeFalsy();
    expect(mockStripeSubscriptionsRetrieve).toHaveBeenCalledWith('sub_123');
    expect(mockUpdateUserBillingStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        clerkUserId: 'user_abc123',
        isPro: true,
        stripeSubscriptionId: 'sub_123',
        eventType: 'payment_succeeded',
        metadata: expect.objectContaining({
          logicalOrderId: 'in_123',
          acquisitionId: '7f5bb735-8e88-4d78-ae32-5228cc12a8bb',
          agentIntentId: 'f3d8b4dc-e451-4af4-8cd3-5a64b27530a9',
          agentChannel: 'agent-handoff',
          agentOffer: 'artist-visibility-offer-contract-v1',
          agentRail: 'ordinary-web-checkout',
          agentDecisionRevision: 'decision-r4',
          agentMatrixRevision: 'matrix-r7',
          grossAmountCents: 19900,
          currency: 'usd',
        }),
      })
    );
    expect(mockInvalidateBillingCache).toHaveBeenCalled();
    expect(mockTrackServerEvent).toHaveBeenCalledWith(
      'payment_succeeded',
      expect.objectContaining({ stripeEventId: 'evt_payment_123' }),
      undefined,
      {
        eventIdentity: 'stripe:evt_payment_123',
        occurredAt: stripeEventTimestamp,
      }
    );
  });

  it('handles invoice with expanded subscription object', async () => {
    const mockSubscription = {
      id: 'sub_expanded',
      status: 'active',
      customer: 'cus_456',
      metadata: { clerk_user_id: 'user_def456' },
      items: { data: [{ price: { id: 'price_pro_yearly' } }] },
    } as unknown as Stripe.Subscription;

    mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);

    const context: WebhookContext = {
      event: {
        id: 'evt_payment_expanded',
        type: 'invoice.payment_succeeded',
        created: Math.floor(Date.now() / 1000),
        data: {
          object: {
            id: 'in_expanded',
            customer: 'cus_456',
            subscription: { id: 'sub_expanded' },
            amount_due: 20000,
            attempt_count: 1,
          } as unknown as Stripe.Invoice,
        },
      } as Stripe.Event,
      stripeEventId: 'evt_payment_expanded',
      stripeEventTimestamp: new Date(),
    };

    const result = await handler.handle(context);

    expect(result.success).toBe(true);
    expect(mockStripeSubscriptionsRetrieve).toHaveBeenCalledWith(
      'sub_expanded'
    );
  });

  it('skips processing for invoices without subscription (one-time payment)', async () => {
    const context: WebhookContext = {
      event: {
        id: 'evt_onetime',
        type: 'invoice.payment_succeeded',
        created: Math.floor(Date.now() / 1000),
        data: {
          object: {
            id: 'in_onetime',
            customer: 'cus_123',
            subscription: null,
            amount_due: 5000,
            attempt_count: 1,
          } as unknown as Stripe.Invoice,
        },
      } as Stripe.Event,
      stripeEventId: 'evt_onetime',
      stripeEventTimestamp: new Date(),
    };

    const result = await handler.handle(context);

    expect(result.success).toBe(true);
    expect(result.skipped).toBe(true);
    expect(result.reason).toBe('invoice_has_no_subscription');
    expect(mockStripeSubscriptionsRetrieve).not.toHaveBeenCalled();
    expect(mockUpdateUserBillingStatus).not.toHaveBeenCalled();
    expect(mockInvalidateBillingCache).not.toHaveBeenCalled();
  });

  it('falls back to Stripe customer lookup when metadata is missing', async () => {
    const mockSubscription = {
      id: 'sub_no_meta',
      status: 'active',
      customer: 'cus_789',
      metadata: {},
      items: { data: [{ price: { id: 'price_pro' } }] },
    } as unknown as Stripe.Subscription;

    mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);
    mockGetUserIdFromStripeCustomer.mockResolvedValue('user_fallback_789');

    const context: WebhookContext = {
      event: {
        id: 'evt_no_meta',
        type: 'invoice.payment_succeeded',
        created: Math.floor(Date.now() / 1000),
        data: {
          object: {
            id: 'in_no_meta',
            customer: 'cus_789',
            subscription: 'sub_no_meta',
            amount_due: 2000,
            attempt_count: 1,
          } as unknown as Stripe.Invoice,
        },
      } as Stripe.Event,
      stripeEventId: 'evt_no_meta',
      stripeEventTimestamp: new Date(),
    };

    const result = await handler.handle(context);

    expect(result.success).toBe(true);
    expect(result.skipped).toBeFalsy();
    expect(mockLogFallback).toHaveBeenCalledWith(
      'No user ID in subscription metadata',
      expect.objectContaining({ event: 'invoice.payment_succeeded' })
    );
    expect(mockGetUserIdFromStripeCustomer).toHaveBeenCalledWith('cus_789');
    expect(mockUpdateUserBillingStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        clerkUserId: 'user_fallback_789',
      })
    );
  });

  it('flags an unattributed paid invoice for reconciliation instead of skipping', async () => {
    const mockSubscription = {
      id: 'sub_unknown_user',
      status: 'active',
      customer: 'cus_unknown',
      metadata: {},
      items: { data: [{ price: { id: 'price_pro' } }] },
    } as unknown as Stripe.Subscription;

    mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);
    mockGetUserIdFromStripeCustomer.mockResolvedValue(null);

    const context: WebhookContext = {
      event: {
        id: 'evt_unknown_user',
        type: 'invoice.payment_succeeded',
        created: Math.floor(Date.now() / 1000),
        data: {
          object: {
            id: 'in_unknown_user',
            customer: 'cus_unknown',
            subscription: 'sub_unknown_user',
            amount_due: 2000,
            attempt_count: 1,
          } as unknown as Stripe.Invoice,
        },
      } as Stripe.Event,
      stripeEventId: 'evt_unknown_user',
      stripeEventTimestamp: new Date(),
    };

    // Never ack and forget a paid invoice: the handler raises a
    // reconciliation error so the route durably marks the stored event
    // needs_reconciliation (unprocessed, replayable) before any 2xx.
    const failure = await handler.handle(context).then(
      () => null,
      (error: unknown) => error
    );

    expect(isStripeReconciliationRequiredError(failure)).toBe(true);
    expect(failure).toMatchObject({
      reason: 'invoice_unattributed',
      context: expect.objectContaining({
        invoiceId: 'in_unknown_user',
        subscriptionId: 'sub_unknown_user',
        customerId: 'cus_unknown',
      }),
    });
    expect(mockGetUserIdFromStripeCustomer).toHaveBeenCalledWith('cus_unknown');
    expect(mockUpdateUserBillingStatus).not.toHaveBeenCalled();
    // The route's reconciliation marker alerts once; no duplicate capture here.
    expect(mockCaptureCriticalError).not.toHaveBeenCalledWith(
      'Error handling payment success webhook',
      expect.anything(),
      expect.anything()
    );
  });

  it('throws on payment success errors so Stripe can retry', async () => {
    mockStripeSubscriptionsRetrieve.mockRejectedValue(
      new Error('Stripe API error')
    );

    const context: WebhookContext = {
      event: {
        id: 'evt_error',
        type: 'invoice.payment_succeeded',
        created: Math.floor(Date.now() / 1000),
        data: {
          object: {
            id: 'in_error',
            customer: 'cus_error',
            subscription: 'sub_error',
            amount_due: 2000,
            attempt_count: 1,
          } as unknown as Stripe.Invoice,
        },
      } as Stripe.Event,
      stripeEventId: 'evt_error',
      stripeEventTimestamp: new Date(),
    };

    await expect(handler.handle(context)).rejects.toThrow('Stripe API error');

    expect(mockCaptureCriticalError).toHaveBeenCalledWith(
      'Error handling payment success webhook',
      expect.any(Error),
      expect.objectContaining({
        invoiceId: 'in_error',
        route: '/api/stripe/webhooks',
        event: 'invoice.payment_succeeded',
      })
    );
  });

  it('rethrows customer lookup errors so Stripe retries', async () => {
    const mockSubscription = {
      id: 'sub_lookup_error',
      status: 'active',
      customer: 'cus_lookup_error',
      metadata: {},
      items: { data: [{ price: { id: 'price_pro' } }] },
    } as unknown as Stripe.Subscription;

    mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);
    mockGetUserIdFromStripeCustomer.mockRejectedValue(
      new Error('DB unavailable')
    );

    const context: WebhookContext = {
      event: {
        id: 'evt_lookup_error',
        type: 'invoice.payment_succeeded',
        created: Math.floor(Date.now() / 1000),
        data: {
          object: {
            id: 'in_lookup_error',
            customer: 'cus_lookup_error',
            subscription: 'sub_lookup_error',
            amount_due: 2000,
            attempt_count: 1,
          } as unknown as Stripe.Invoice,
        },
      } as Stripe.Event,
      stripeEventId: 'evt_lookup_error',
      stripeEventTimestamp: new Date(),
    };

    await expect(handler.handle(context)).rejects.toThrow('DB unavailable');
  });

  it('processes trialing subscription status', async () => {
    const mockSubscription = {
      id: 'sub_trial',
      status: 'trialing',
      customer: 'cus_trial',
      metadata: { clerk_user_id: 'user_trial' },
      items: { data: [{ price: { id: 'price_pro' } }] },
    } as unknown as Stripe.Subscription;

    mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);

    const context: WebhookContext = {
      event: {
        id: 'evt_trial',
        type: 'invoice.payment_succeeded',
        created: Math.floor(Date.now() / 1000),
        data: {
          object: {
            id: 'in_trial',
            customer: 'cus_trial',
            subscription: 'sub_trial',
            amount_due: 0,
            attempt_count: 1,
          } as unknown as Stripe.Invoice,
        },
      } as Stripe.Event,
      stripeEventId: 'evt_trial',
      stripeEventTimestamp: new Date(),
    };

    const result = await handler.handle(context);

    expect(result.success).toBe(true);
    expect(mockUpdateUserBillingStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        isPro: true,
      })
    );
  });
});
