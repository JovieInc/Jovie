/**
 * Charge Handler Tests
 *
 * Refunds and disputes on subscription charges must revoke Pro. One-time
 * charges, partial refunds, and historical goodwill refunds must not.
 */

import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockStripeSubscriptionsRetrieve,
  mockStripeSubscriptionsCancel,
  mockStripeInvoicesRetrieve,
  mockStripeChargesRetrieve,
  mockStripePaymentIntentsRetrieve,
  mockStripeInvoicePaymentsList,
  mockGetUserIdFromStripeCustomer,
  mockInvalidateBillingCache,
  mockUpdateUserBillingStatus,
  mockCaptureCriticalError,
  mockLogFallback,
  mockExpireReferralOnChurn,
  mockReverseReferralCommission,
  mockSendSlackMessage,
  mockLoggerWarn,
} = vi.hoisted(() => ({
  mockStripeSubscriptionsRetrieve: vi.fn(),
  mockStripeSubscriptionsCancel: vi.fn(),
  mockStripeInvoicesRetrieve: vi.fn(),
  mockStripeChargesRetrieve: vi.fn(),
  mockStripePaymentIntentsRetrieve: vi.fn(),
  mockStripeInvoicePaymentsList: vi.fn(),
  mockGetUserIdFromStripeCustomer: vi.fn(),
  mockInvalidateBillingCache: vi.fn(),
  mockUpdateUserBillingStatus: vi.fn(),
  mockCaptureCriticalError: vi.fn(),
  mockLogFallback: vi.fn(),
  mockExpireReferralOnChurn: vi.fn(),
  mockReverseReferralCommission: vi.fn(),
  mockSendSlackMessage: vi.fn(),
  mockLoggerWarn: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: { select: vi.fn() },
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('@/lib/redis', () => ({
  getRedis: vi.fn(() => null),
}));

vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    subscriptions: {
      retrieve: mockStripeSubscriptionsRetrieve,
      cancel: mockStripeSubscriptionsCancel,
    },
    invoices: {
      retrieve: mockStripeInvoicesRetrieve,
    },
    charges: {
      retrieve: mockStripeChargesRetrieve,
    },
    paymentIntents: {
      retrieve: mockStripePaymentIntentsRetrieve,
    },
    invoicePayments: {
      list: mockStripeInvoicePaymentsList,
    },
  },
}));

vi.mock('@/lib/stripe/webhooks/utils', async () => {
  const actual = await vi.importActual<
    typeof import('@/lib/stripe/webhooks/utils')
  >('@/lib/stripe/webhooks/utils');
  return {
    ...actual,
    getUserIdFromStripeCustomer: mockGetUserIdFromStripeCustomer,
    invalidateBillingCache: mockInvalidateBillingCache,
  };
});

vi.mock('@/lib/stripe/customer-sync', () => ({
  updateUserBillingStatus: mockUpdateUserBillingStatus,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mockCaptureCriticalError,
  logFallback: mockLogFallback,
}));

vi.mock('@/lib/referrals/service', () => ({
  expireReferralOnChurn: mockExpireReferralOnChurn,
  reverseReferralCommission: mockReverseReferralCommission,
}));

vi.mock('@/lib/notifications/providers/slack', () => ({
  sendSlackMessage: mockSendSlackMessage,
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: {
    warn: mockLoggerWarn,
    info: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

import {
  ChargeHandler,
  chargeHandler,
  StripeWriteBlockedError,
} from '@/lib/stripe/webhooks/handlers/charge-handler';
import type { WebhookContext } from '@/lib/stripe/webhooks/types';
import { isSupportedEventType } from '@/lib/stripe/webhooks/types';

function subscriptionInvoice(id = 'in_latest'): Stripe.Invoice {
  return {
    id,
    parent: {
      subscription_details: { subscription: 'sub_123' },
    },
  } as Stripe.Invoice;
}

function activeSubscription(
  overrides: Partial<Stripe.Subscription> = {}
): Stripe.Subscription {
  return {
    id: 'sub_123',
    status: 'active',
    customer: 'cus_123',
    latest_invoice: 'in_latest',
    metadata: { clerk_user_id: 'user_abc' },
    items: { data: [{ price: { id: 'price_pro' } }] },
    ...overrides,
  } as Stripe.Subscription;
}

function refundedCharge(
  overrides: Partial<Stripe.Charge> & { invoice?: unknown } = {}
): Stripe.Charge {
  return {
    id: 'ch_123',
    object: 'charge',
    refunded: true,
    amount: 1999,
    amount_refunded: 1999,
    customer: 'cus_123',
    payment_intent: 'pi_123',
    invoice: 'in_latest',
    ...overrides,
  } as unknown as Stripe.Charge;
}

function refundContext(
  charge: Stripe.Charge,
  eventId = 'evt_refund'
): WebhookContext {
  return {
    event: {
      id: eventId,
      type: 'charge.refunded',
      created: Math.floor(Date.now() / 1000),
      data: { object: charge },
    } as Stripe.Event,
    stripeEventId: eventId,
    stripeEventTimestamp: new Date(),
  };
}

function disputeContext(
  dispute: Partial<Stripe.Dispute> = {},
  eventId = 'evt_dispute'
): WebhookContext {
  return {
    event: {
      id: eventId,
      type: 'charge.dispute.created',
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: 'dp_123',
          charge: 'ch_123',
          status: 'needs_response',
          ...dispute,
        } as Stripe.Dispute,
      },
    } as Stripe.Event,
    stripeEventId: eventId,
    stripeEventTimestamp: new Date(),
  };
}

describe('@critical ChargeHandler', () => {
  let handler: ChargeHandler;

  beforeEach(() => {
    vi.clearAllMocks();
    handler = new ChargeHandler();

    mockUpdateUserBillingStatus.mockResolvedValue({
      success: true,
      appUserId: 'app_user_123',
    });
    mockInvalidateBillingCache.mockResolvedValue(undefined);
    mockExpireReferralOnChurn.mockResolvedValue(undefined);
    mockReverseReferralCommission.mockResolvedValue(undefined);
    mockSendSlackMessage.mockResolvedValue({ status: 'sent' });
    mockStripeSubscriptionsCancel.mockResolvedValue({
      id: 'sub_123',
      status: 'canceled',
    });
    mockStripeInvoicesRetrieve.mockResolvedValue(subscriptionInvoice());
    mockStripeSubscriptionsRetrieve.mockResolvedValue(activeSubscription());
    mockStripeChargesRetrieve.mockResolvedValue(refundedCharge());
    mockStripePaymentIntentsRetrieve.mockResolvedValue({
      id: 'pi_123',
      invoice: 'in_latest',
    });
    mockCaptureCriticalError.mockResolvedValue(undefined);
  });

  describe('eventTypes', () => {
    it('handles charge.refunded and charge.dispute.created', () => {
      expect(handler.eventTypes).toContain('charge.refunded');
      expect(handler.eventTypes).toContain('charge.dispute.created');
      expect(handler.eventTypes).toHaveLength(2);
      expect(isSupportedEventType('charge.refunded')).toBe(true);
      expect(isSupportedEventType('charge.dispute.created')).toBe(true);
      expect(chargeHandler.eventTypes).toEqual(handler.eventTypes);
    });
  });

  describe('commission reversal and alerts', () => {
    it.each(['refund', 'dispute'])(
      'reverses the exact invoice and alerts for a %s',
      async kind => {
        const context =
          kind === 'refund'
            ? refundContext(refundedCharge())
            : disputeContext();
        await handler.handle(context);
        expect(mockReverseReferralCommission).toHaveBeenCalledWith('in_latest');
        expect(mockSendSlackMessage).toHaveBeenCalledWith({
          text: expect.stringContaining(context.stripeEventId),
        });
        const text = mockSendSlackMessage.mock.calls[0][0].text;
        expect(text).toContain(context.event.type);
        expect(text).toContain('ch_123');
        expect(text).toContain('manual recovery');
        expect(mockSendSlackMessage.mock.invocationCallOrder[0]).toBeLessThan(
          mockReverseReferralCommission.mock.invocationCallOrder[0]
        );
      }
    );

    it('cancels historical invoice commission while preserving current entitlement', async () => {
      mockStripeInvoicesRetrieve.mockResolvedValue(
        subscriptionInvoice('in_old')
      );
      const result = await handler.handle(
        refundContext(refundedCharge({ invoice: 'in_old' }))
      );
      expect(result.reason).toBe('historical_invoice_refund');
      expect(mockReverseReferralCommission).toHaveBeenCalledWith('in_old');
      expect(mockUpdateUserBillingStatus).not.toHaveBeenCalled();
      expect(mockStripeSubscriptionsCancel).not.toHaveBeenCalled();
    });

    it('retries failed commission writes even when a newer billing event now exists', async () => {
      mockReverseReferralCommission.mockRejectedValueOnce(
        new Error('commission DB unavailable')
      );
      const context = refundContext(refundedCharge());
      await expect(handler.handle(context)).rejects.toThrow(
        'commission DB unavailable'
      );
      expect(mockUpdateUserBillingStatus).not.toHaveBeenCalled();
      mockUpdateUserBillingStatus.mockResolvedValue({
        success: true,
        skipped: true,
        reason: 'stale',
      });
      await handler.handle(context);
      expect(mockReverseReferralCommission).toHaveBeenCalledTimes(2);
      expect(mockStripeSubscriptionsCancel).not.toHaveBeenCalled();
    });

    it('alerts even when subscription retrieval fails', async () => {
      mockStripeSubscriptionsRetrieve.mockRejectedValueOnce(
        new Error('Stripe unavailable')
      );
      await expect(handler.handle(disputeContext())).rejects.toThrow(
        'Stripe unavailable'
      );
      expect(mockSendSlackMessage).toHaveBeenCalledOnce();
    });

    it.each(['error', 'skipped'])(
      'continues financial correction when Slack returns %s',
      async status => {
        mockSendSlackMessage.mockResolvedValue({ status });
        expect(await handler.handle(disputeContext())).toEqual({
          success: true,
        });
        expect(mockReverseReferralCommission).toHaveBeenCalledWith('in_latest');
        expect(mockStripeSubscriptionsCancel).toHaveBeenCalledWith('sub_123');
        expect(mockLoggerWarn).toHaveBeenCalledWith(
          'Charge reversal Slack alert was not sent',
          expect.objectContaining({ status })
        );
      }
    );

    it('continues financial correction if the notification provider throws', async () => {
      mockSendSlackMessage.mockRejectedValueOnce(
        new Error('Slack unavailable')
      );
      expect(await handler.handle(disputeContext())).toEqual({ success: true });
      expect(mockLoggerWarn).toHaveBeenCalledWith(
        'Charge reversal Slack alert failed',
        expect.any(Object)
      );
    });

    it('does not reverse commissions or alert for partial refunds or non-subscription charges', async () => {
      await handler.handle(
        refundContext(refundedCharge({ refunded: false, amount_refunded: 100 }))
      );
      mockStripeInvoicesRetrieve.mockResolvedValueOnce({ id: 'in_one_time' });
      await handler.handle(refundContext(refundedCharge()));
      expect(mockReverseReferralCommission).not.toHaveBeenCalled();
      expect(mockSendSlackMessage).not.toHaveBeenCalled();
    });
  });

  describe('charge.refunded', () => {
    it('revokes Pro and cancels the live subscription for a full current-invoice refund', async () => {
      const result = await handler.handle(refundContext(refundedCharge()));

      expect(result).toEqual({ success: true });
      expect(mockUpdateUserBillingStatus).toHaveBeenCalledWith(
        expect.objectContaining({
          clerkUserId: 'user_abc',
          isPro: false,
          stripeSubscriptionId: null,
          eventType: 'charge_refunded',
          metadata: expect.objectContaining({
            invoiceId: 'in_latest',
            chargeId: 'ch_123',
          }),
        })
      );
      expect(mockStripeSubscriptionsCancel).toHaveBeenCalledWith('sub_123');
      expect(mockExpireReferralOnChurn).toHaveBeenCalledWith('app_user_123');
      expect(mockInvalidateBillingCache).toHaveBeenCalledWith('app_user_123');
    });

    it('does not cancel or revoke when replay finds a still-cancelable subscription', async () => {
      const context = refundContext(refundedCharge());
      context.stripeWritesAllowed = false;

      let caught: unknown;
      try {
        await handler.handle(context);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(StripeWriteBlockedError);
      expect((caught as Error).message).toContain(
        'Stripe Dashboard: open subscription sub_123 (status active)'
      );

      expect(mockStripeSubscriptionsCancel).not.toHaveBeenCalled();
      expect(mockUpdateUserBillingStatus).not.toHaveBeenCalled();
      expect(mockSendSlackMessage).not.toHaveBeenCalled();
      expect(mockReverseReferralCommission).toHaveBeenCalled();
    });

    it('revokes locally on replay once the subscription is no longer cancelable', async () => {
      mockStripeSubscriptionsRetrieve.mockResolvedValue({
        ...activeSubscription(),
        status: 'canceled',
      });
      const context = refundContext(refundedCharge());
      context.stripeWritesAllowed = false;

      const result = await handler.handle(context);

      expect(result).toEqual({ success: true });
      expect(mockUpdateUserBillingStatus).toHaveBeenCalledWith(
        expect.objectContaining({ isPro: false, stripeSubscriptionId: null })
      );
      expect(mockStripeSubscriptionsCancel).not.toHaveBeenCalled();
      expect(mockSendSlackMessage).not.toHaveBeenCalled();
    });

    it('is safe to replay: a second identical refund still revokes and cancels', async () => {
      const context = refundContext(refundedCharge(), 'evt_refund_replay');

      const first = await handler.handle(context);
      const second = await handler.handle(context);

      expect(first.success).toBe(true);
      expect(second.success).toBe(true);
      expect(mockUpdateUserBillingStatus).toHaveBeenCalledTimes(2);
      expect(mockStripeSubscriptionsCancel).toHaveBeenCalledTimes(2);
    });

    it('skips partial refunds without touching billing', async () => {
      const result = await handler.handle(
        refundContext(
          refundedCharge({
            refunded: false,
            amount_refunded: 500,
          })
        )
      );

      expect(result).toEqual({
        success: true,
        skipped: true,
        reason: 'partial_refund',
      });
      expect(mockUpdateUserBillingStatus).not.toHaveBeenCalled();
      expect(mockStripeSubscriptionsCancel).not.toHaveBeenCalled();
    });

    it('skips one-time charges that have no invoice', async () => {
      const result = await handler.handle(
        refundContext(refundedCharge({ invoice: null, payment_intent: null }))
      );

      expect(result).toEqual({
        success: true,
        skipped: true,
        reason: 'charge_has_no_invoice',
      });
      expect(mockUpdateUserBillingStatus).not.toHaveBeenCalled();
    });

    it('skips invoices that are not subscription invoices', async () => {
      mockStripeInvoicesRetrieve.mockResolvedValue({ id: 'in_one_time' });

      const result = await handler.handle(refundContext(refundedCharge()));

      expect(result).toEqual({
        success: true,
        skipped: true,
        reason: 'invoice_has_no_subscription',
      });
      expect(mockUpdateUserBillingStatus).not.toHaveBeenCalled();
    });

    it('skips historical goodwill refunds of older invoices', async () => {
      mockStripeInvoicesRetrieve.mockResolvedValue(
        subscriptionInvoice('in_old')
      );

      const result = await handler.handle(
        refundContext(refundedCharge({ invoice: 'in_old' }))
      );

      expect(result).toEqual({
        success: true,
        skipped: true,
        reason: 'historical_invoice_refund',
      });
      expect(mockUpdateUserBillingStatus).not.toHaveBeenCalled();
      expect(mockStripeSubscriptionsCancel).not.toHaveBeenCalled();
    });

    it('falls back to customer lookup when subscription metadata is missing', async () => {
      mockStripeSubscriptionsRetrieve.mockResolvedValue(
        activeSubscription({ metadata: {} })
      );
      mockGetUserIdFromStripeCustomer.mockResolvedValue('user_from_db');

      const result = await handler.handle(refundContext(refundedCharge()));

      expect(result.success).toBe(true);
      expect(mockLogFallback).toHaveBeenCalled();
      expect(mockGetUserIdFromStripeCustomer).toHaveBeenCalledWith('cus_123');
      expect(mockUpdateUserBillingStatus).toHaveBeenCalledWith(
        expect.objectContaining({ clerkUserId: 'user_from_db', isPro: false })
      );
    });

    it('skips when the user cannot be identified', async () => {
      mockStripeSubscriptionsRetrieve.mockResolvedValue(
        activeSubscription({ metadata: {}, customer: 'cus_unknown' })
      );
      mockGetUserIdFromStripeCustomer.mockResolvedValue(null);

      const result = await handler.handle(refundContext(refundedCharge()));

      expect(result).toEqual({
        success: true,
        skipped: true,
        reason: 'cannot_identify_user_for_charge_reversal',
      });
      expect(mockCaptureCriticalError).toHaveBeenCalled();
      expect(mockUpdateUserBillingStatus).not.toHaveBeenCalled();
    });

    it('does not cancel Stripe when the billing update is a stale-event skip', async () => {
      mockUpdateUserBillingStatus.mockResolvedValue({
        success: true,
        skipped: true,
        reason: 'Event is older than last processed event',
        appUserId: 'app_user_123',
      });

      const result = await handler.handle(refundContext(refundedCharge()));

      expect(result).toEqual({
        success: true,
        skipped: true,
        reason: 'Event is older than last processed event',
      });
      expect(mockStripeSubscriptionsCancel).not.toHaveBeenCalled();
    });

    it('throws when billing update fails so Stripe can retry', async () => {
      mockUpdateUserBillingStatus.mockResolvedValue({
        success: false,
        error: 'Database error',
      });

      await expect(
        handler.handle(refundContext(refundedCharge()))
      ).rejects.toThrow('Failed to downgrade user: Database error');
      expect(mockStripeSubscriptionsCancel).not.toHaveBeenCalled();
    });

    it('does not cancel a subscription that is already canceled', async () => {
      mockStripeSubscriptionsRetrieve.mockResolvedValue(
        activeSubscription({ status: 'canceled' })
      );

      const result = await handler.handle(refundContext(refundedCharge()));

      expect(result.success).toBe(true);
      expect(mockStripeSubscriptionsCancel).not.toHaveBeenCalled();
    });

    it('treats an already-canceled Stripe error as idempotent success', async () => {
      mockStripeSubscriptionsCancel.mockRejectedValue({
        code: 'resource_missing',
        message: 'No such subscription: sub_123',
      });

      const result = await handler.handle(refundContext(refundedCharge()));

      expect(result.success).toBe(true);
    });

    it('treats a concurrent cancel race as idempotent success', async () => {
      mockStripeSubscriptionsCancel.mockRejectedValue({
        code: 'subscription_already_canceled',
        message: 'This subscription has already been canceled.',
      });

      const result = await handler.handle(refundContext(refundedCharge()));

      expect(result.success).toBe(true);
    });

    it('rethrows unexpected Stripe cancel failures after revoke', async () => {
      mockStripeSubscriptionsCancel.mockRejectedValue(
        new Error('stripe timeout')
      );

      await expect(
        handler.handle(refundContext(refundedCharge()))
      ).rejects.toThrow(/subscriptions\.cancel/);
      expect(mockUpdateUserBillingStatus).toHaveBeenCalled();
    });

    it('uses an expanded invoice on the charge without retrieving it', async () => {
      const result = await handler.handle(
        refundContext(
          refundedCharge({
            invoice: { ...subscriptionInvoice(), object: 'invoice' },
          })
        )
      );

      expect(result.success).toBe(true);
      expect(mockStripeInvoicesRetrieve).not.toHaveBeenCalled();
    });

    it('resolves the invoice from payment_intent when charge.invoice is absent', async () => {
      const result = await handler.handle(
        refundContext(
          refundedCharge({
            invoice: null,
            payment_intent: 'pi_123',
          })
        )
      );

      expect(result.success).toBe(true);
      expect(mockStripePaymentIntentsRetrieve).toHaveBeenCalledWith('pi_123');
      expect(mockStripeInvoicesRetrieve).toHaveBeenCalledWith('in_latest');
    });

    it('resolves the invoice through InvoicePayments on the current Stripe API', async () => {
      // 2026-08-26.dahlia: neither Charge.invoice nor PaymentIntent.invoice exists.
      mockStripePaymentIntentsRetrieve.mockResolvedValueOnce({
        id: 'pi_123',
        object: 'payment_intent',
      });
      mockStripeInvoicePaymentsList.mockResolvedValueOnce({
        data: [{ id: 'inpay_1', invoice: 'in_latest' }],
      });

      const result = await handler.handle(
        refundContext(
          refundedCharge({
            invoice: undefined,
            payment_intent: 'pi_123',
          })
        )
      );

      expect(result.success).toBe(true);
      expect(mockStripeInvoicePaymentsList).toHaveBeenCalledWith({
        payment: { type: 'payment_intent', payment_intent: 'pi_123' },
        limit: 1,
      });
      expect(mockStripeInvoicesRetrieve).toHaveBeenCalledWith('in_latest');
      expect(mockUpdateUserBillingStatus).toHaveBeenCalled();
    });

    it('skips unhandled event types', async () => {
      const result = await handler.handle({
        // Deliberately mismatched payload: the handler must ignore the type.
        event: {
          id: 'evt_other',
          type: 'invoice.payment_succeeded',
          created: Math.floor(Date.now() / 1000),
          data: { object: refundedCharge() },
        } as unknown as Stripe.Event,
        stripeEventId: 'evt_other',
        stripeEventTimestamp: new Date(),
      });

      expect(result).toEqual({
        success: true,
        skipped: true,
        reason: 'unhandled_event_type',
      });
    });
  });

  describe('charge.dispute.created', () => {
    it('revokes Pro for a subscription chargeback', async () => {
      const result = await handler.handle(disputeContext());

      expect(result).toEqual({ success: true });
      expect(mockStripeChargesRetrieve).toHaveBeenCalledWith('ch_123');
      expect(mockUpdateUserBillingStatus).toHaveBeenCalledWith(
        expect.objectContaining({
          clerkUserId: 'user_abc',
          isPro: false,
          eventType: 'charge_disputed',
          metadata: expect.objectContaining({
            disputeId: 'dp_123',
            disputeStatus: 'needs_response',
          }),
        })
      );
      expect(mockStripeSubscriptionsCancel).toHaveBeenCalledWith('sub_123');
    });

    it('revokes even when the disputed invoice is historical', async () => {
      mockStripeInvoicesRetrieve.mockResolvedValue(
        subscriptionInvoice('in_old')
      );
      mockStripeChargesRetrieve.mockResolvedValue(
        refundedCharge({ invoice: 'in_old' })
      );

      const result = await handler.handle(disputeContext());

      expect(result.success).toBe(true);
      expect(mockUpdateUserBillingStatus).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'charge_disputed', isPro: false })
      );
    });

    it('uses an expanded charge on the dispute without retrieving it', async () => {
      const result = await handler.handle(
        disputeContext({
          charge: refundedCharge(),
        })
      );

      expect(result.success).toBe(true);
      expect(mockStripeChargesRetrieve).not.toHaveBeenCalled();
    });

    it('skips disputes with no charge id', async () => {
      const result = await handler.handle(
        disputeContext({ charge: '' as unknown as string })
      );

      expect(result).toEqual({
        success: true,
        skipped: true,
        reason: 'dispute_has_no_charge',
      });
      expect(mockUpdateUserBillingStatus).not.toHaveBeenCalled();
    });

    it('is safe to replay a dispute event', async () => {
      const context = disputeContext({}, 'evt_dispute_replay');

      await handler.handle(context);
      await handler.handle(context);

      expect(mockUpdateUserBillingStatus).toHaveBeenCalledTimes(2);
      expect(mockStripeSubscriptionsCancel).toHaveBeenCalledTimes(2);
    });
  });
});
