/**
 * Payment Handler Tests - owner or subscription missing (JOV-14727)
 *
 * Invoice events whose subscription Stripe no longer has, or whose user this
 * database does not have, must raise a reconciliation error instead of a
 * retry-forever failure. Mocks match payment-handler.critical.test.ts.
 */
vi.mock('@/lib/server-analytics', () => ({
  trackServerEvent: vi.fn(async () => ({
    ok: true as const,
    eventId: 'server-event-1',
    deduplicated: false,
  })),
  trackServerEventTx: vi.fn(async () => ({
    ok: true as const,
    eventId: 'server-event-1',
    deduplicated: false,
  })),
}));

import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Hoisted mocks - must be defined before vi.mock calls
const {
  mockStripeSubscriptionsRetrieve,
  mockGetUserIdFromStripeCustomer,
  mockInvalidateBillingCache,
  mockUpdateUserBillingStatus,
  mockGetPlanFromPriceId,
  mockCaptureCriticalError,
  mockCaptureWarning,
  mockLogFallback,
  mockRecordCommission,
  mockSendPaymentFailedEmail,
  mockSendPaymentRecoveredEmail,
  mockShouldSendDunningEmail,
  mockLoggerWarn,
} = vi.hoisted(() => ({
  mockStripeSubscriptionsRetrieve: vi.fn(),
  mockGetUserIdFromStripeCustomer: vi.fn(),
  mockInvalidateBillingCache: vi.fn(),
  mockUpdateUserBillingStatus: vi.fn(),
  mockGetPlanFromPriceId: vi.fn(),
  mockCaptureCriticalError: vi.fn(),
  mockCaptureWarning: vi.fn(),
  mockLogFallback: vi.fn(),
  mockRecordCommission: vi.fn(),
  mockSendPaymentFailedEmail: vi.fn(),
  mockSendPaymentRecoveredEmail: vi.fn(),
  mockShouldSendDunningEmail: vi.fn(),
  mockLoggerWarn: vi.fn(),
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
  captureWarning: mockCaptureWarning,
  logFallback: mockLogFallback,
}));

vi.mock('@/lib/referrals/service', () => ({
  recordCommission: mockRecordCommission,
}));

vi.mock('@/lib/stripe/dunning', () => ({
  sendPaymentFailedEmail: mockSendPaymentFailedEmail,
  sendPaymentRecoveredEmail: mockSendPaymentRecoveredEmail,
  shouldSendDunningEmail: mockShouldSendDunningEmail,
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: {
    warn: mockLoggerWarn,
    info: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

// Import after mocks are set up
import { PaymentHandler } from '@/lib/stripe/webhooks/handlers/payment-handler';
import type { WebhookContext } from '@/lib/stripe/webhooks/types';

describe('@critical PaymentHandler - owner or subscription missing', () => {
  let handler: PaymentHandler;

  beforeEach(() => {
    vi.clearAllMocks();
    handler = new PaymentHandler();

    // Default mock implementations
    mockGetPlanFromPriceId.mockReturnValue('standard');
    mockUpdateUserBillingStatus.mockResolvedValue({
      success: true,
      appUserId: 'app_user_default',
    });
    mockInvalidateBillingCache.mockResolvedValue(undefined);
    mockRecordCommission.mockResolvedValue(undefined);
    mockSendPaymentFailedEmail.mockResolvedValue({ success: true });
    mockSendPaymentRecoveredEmail.mockResolvedValue({ success: true });
    mockShouldSendDunningEmail.mockReturnValue(false);
    mockCaptureCriticalError.mockResolvedValue(undefined);
  });

  describe('owner or subscription missing (JOV-14727)', () => {
    function invoiceContext(
      type: 'invoice.payment_succeeded' | 'invoice.payment_failed'
    ): WebhookContext {
      return {
        event: {
          id: `evt_missing_${type}`,
          type,
          livemode: false,
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'in_missing',
              livemode: false,
              amount_paid: 1200,
              amount_due: 1200,
              currency: 'usd',
              attempt_count: 1,
              parent: {
                subscription_details: { subscription: 'sub_gone' },
              },
            } as unknown as Stripe.Invoice,
          },
        } as Stripe.Event,
        stripeEventId: `evt_missing_${type}`,
        stripeEventTimestamp: new Date(),
      };
    }

    it.each(['invoice.payment_succeeded', 'invoice.payment_failed'] as const)(
      '%s raises subscription_not_found when Stripe no longer has the subscription',
      async type => {
        mockStripeSubscriptionsRetrieve.mockRejectedValue(
          Object.assign(new Error("No such subscription: 'sub_gone'"), {
            code: 'resource_missing',
          })
        );

        await expect(
          handler.handle(invoiceContext(type))
        ).rejects.toMatchObject({
          name: 'StripeReconciliationRequiredError',
          reason: 'subscription_not_found',
        });
        expect(mockCaptureCriticalError).not.toHaveBeenCalled();
      }
    );

    it('keeps other Stripe read failures retryable', async () => {
      mockStripeSubscriptionsRetrieve.mockRejectedValue(
        Object.assign(new Error('Stripe is unavailable'), {
          code: 'api_connection_error',
        })
      );

      await expect(
        handler.handle(invoiceContext('invoice.payment_succeeded'))
      ).rejects.toThrow('Stripe is unavailable');
    });

    it.each([
      ['invoice.payment_succeeded', 'active'],
      ['invoice.payment_succeeded', 'canceled'],
      ['invoice.payment_failed', 'past_due'],
    ] as const)(
      '%s on a %s subscription raises owner_not_found when the user is not in this database',
      async (type, status) => {
        mockStripeSubscriptionsRetrieve.mockResolvedValue({
          id: 'sub_gone',
          status,
          livemode: false,
          customer: 'cus_other_env',
          metadata: { clerk_user_id: 'user_from_other_environment' },
          items: { data: [{ price: { id: 'price_pro' } }] },
        });
        mockUpdateUserBillingStatus.mockResolvedValue({
          success: false,
          error: 'User not found',
          userNotFound: true,
        });

        await expect(
          handler.handle(invoiceContext(type))
        ).rejects.toMatchObject({
          name: 'StripeReconciliationRequiredError',
          reason: 'owner_not_found',
        });
      }
    );
  });
});
