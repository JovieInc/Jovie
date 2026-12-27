/**
 * Shared mock harness for the ChargeHandler tests (charge-handler.test.ts and
 * charge-handler.reversal-retry.test.ts). Importing this module registers the
 * Stripe client, billing, referral, Slack and logger mocks.
 */

import type Stripe from 'stripe';
import { vi } from 'vitest';
import type { WebhookContext } from '@/lib/stripe/webhooks/types';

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
  mockMarkClaimPaymentsReversed,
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
  mockMarkClaimPaymentsReversed: vi.fn(),
}));

vi.mock('@/lib/claim/claim-verification.server', () => ({
  markClaimPaymentsReversed: mockMarkClaimPaymentsReversed,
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
  captureWarning: vi.fn(),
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
  } as Stripe.Charge;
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

/** Reset every mock to the default happy path; call from beforeEach. */
export function resetChargeHandlerMocks() {
  vi.clearAllMocks();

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
}

export {
  activeSubscription,
  disputeContext,
  mockCaptureCriticalError,
  mockExpireReferralOnChurn,
  mockGetUserIdFromStripeCustomer,
  mockInvalidateBillingCache,
  mockLogFallback,
  mockLoggerWarn,
  mockReverseReferralCommission,
  mockSendSlackMessage,
  mockStripeChargesRetrieve,
  mockStripeInvoicePaymentsList,
  mockStripeInvoicesRetrieve,
  mockStripePaymentIntentsRetrieve,
  mockStripeSubscriptionsCancel,
  mockStripeSubscriptionsRetrieve,
  mockUpdateUserBillingStatus,
  refundContext,
  refundedCharge,
  subscriptionInvoice,
};
