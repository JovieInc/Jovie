/**
 * Checkout Handler Tests
 *
 * Tests for the CheckoutSessionHandler which processes
 * checkout.session.completed webhook events.
 */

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
  mockLogFallback,
  mockAttributeLeadPaidConversionByAppUserId,
  mockActivateReferral,
  mockLoggerWarn,
  mockAdmitPaidUser,
} = vi.hoisted(() => ({
  mockStripeSubscriptionsRetrieve: vi.fn(),
  mockGetUserIdFromStripeCustomer: vi.fn(),
  mockInvalidateBillingCache: vi.fn(),
  mockUpdateUserBillingStatus: vi.fn(),
  mockGetPlanFromPriceId: vi.fn(),
  mockCaptureCriticalError: vi.fn(),
  mockLogFallback: vi.fn(),
  mockAttributeLeadPaidConversionByAppUserId: vi.fn(),
  mockActivateReferral: vi.fn(),
  mockLoggerWarn: vi.fn(),
  mockAdmitPaidUser: vi.fn(),
}));

vi.mock('@/lib/claim/claim-verification.server', () => ({
  markClaimVerificationsPaid: vi.fn().mockResolvedValue(0),
}));

vi.mock('@/lib/waitlist/paid-admission', () => ({
  admitPaidUser: mockAdmitPaidUser,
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
  logFallback: mockLogFallback,
}));

vi.mock('@/lib/leads/funnel-events', () => ({
  attributeLeadPaidConversionByAppUserId:
    mockAttributeLeadPaidConversionByAppUserId,
}));

vi.mock('@/lib/referrals/service', () => ({
  activateReferral: mockActivateReferral,
}));

vi.mock('@/lib/email/paid-welcome', () => ({
  enqueuePaidWelcomeAfterEntitlement: vi.fn(),
  maybeSendPaidWelcomeAfterEntitlement: vi.fn(),
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: {
    warn: mockLoggerWarn,
  },
}));

// Import after mocks are set up
import { enqueuePaidWelcomeAfterEntitlement } from '@/lib/email/paid-welcome';
import {
  CheckoutSessionHandler,
  checkoutSessionHandler,
} from '@/lib/stripe/webhooks/handlers/checkout-handler';
import type { WebhookContext } from '@/lib/stripe/webhooks/types';

describe('@critical CheckoutSessionHandler', () => {
  let handler: CheckoutSessionHandler;

  beforeEach(() => {
    vi.clearAllMocks();
    handler = new CheckoutSessionHandler();

    // Default mock implementations
    mockGetPlanFromPriceId.mockReturnValue('standard');
    mockUpdateUserBillingStatus.mockResolvedValue({
      success: true,
      appUserId: 'app_user_default',
    });
    mockInvalidateBillingCache.mockResolvedValue(undefined);
    mockAttributeLeadPaidConversionByAppUserId.mockResolvedValue(undefined);
    mockActivateReferral.mockResolvedValue(undefined);
    mockAdmitPaidUser.mockResolvedValue({ admitted: true });
  });

  describe('eventTypes', () => {
    it('handles checkout.session.completed event type', () => {
      expect(handler.eventTypes).toContain('checkout.session.completed');
      expect(handler.eventTypes).toHaveLength(1);
    });
  });

  describe('handle - successful checkout', () => {
    it('processes checkout session with user ID in metadata', async () => {
      const betterAuthRow = {
        id: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
        clerkId: 'ba:better_auth_123',
      };
      const mockSubscription = {
        id: 'sub_123',
        status: 'active',
        customer: 'cus_123',
        items: { data: [{ price: { id: 'price_pro_monthly' } }] },
      } as unknown as Stripe.Subscription;

      mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);
      mockUpdateUserBillingStatus.mockResolvedValue({
        success: true,
        appUserId: betterAuthRow.id,
      });

      const context: WebhookContext = {
        event: {
          id: 'evt_123',
          type: 'checkout.session.completed',
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'cs_test_123',
              customer: 'cus_123',
              subscription: 'sub_123',
              metadata: { clerk_user_id: betterAuthRow.id },
            } as unknown as Stripe.Checkout.Session,
          },
        } as Stripe.Event,
        stripeEventId: 'evt_123',
        stripeEventTimestamp: new Date(),
      };

      const result = await handler.handle(context);

      expect(result.success).toBe(true);
      expect(result.skipped).toBeFalsy();
      expect(mockStripeSubscriptionsRetrieve).toHaveBeenCalledWith('sub_123');
      expect(mockUpdateUserBillingStatus).toHaveBeenCalledWith(
        expect.objectContaining({
          clerkUserId: betterAuthRow.id,
          isPro: true,
          stripeSubscriptionId: 'sub_123',
          eventType: 'subscription_created',
        })
      );
      expect(mockInvalidateBillingCache).toHaveBeenCalled();
      // A verified active subscription admits the buyer past the waitlist.
      expect(mockAdmitPaidUser).toHaveBeenCalledWith({
        appUserId: betterAuthRow.id,
        cacheKeys: [betterAuthRow.id],
      });
      expect(mockActivateReferral).toHaveBeenCalledWith(betterAuthRow.id);
      expect(mockActivateReferral).not.toHaveBeenCalledWith(
        betterAuthRow.clerkId
      );
      expect(mockAttributeLeadPaidConversionByAppUserId).toHaveBeenCalledWith(
        betterAuthRow.id,
        'sub_123',
        undefined
      );
      expect(enqueuePaidWelcomeAfterEntitlement).toHaveBeenCalledWith(
        expect.objectContaining({
          appUserId: betterAuthRow.id,
          clerkUserId: betterAuthRow.id,
          subscription: expect.objectContaining({ id: 'sub_123' }),
        })
      );

      // Should not use fallback when metadata is present
      expect(mockGetUserIdFromStripeCustomer).not.toHaveBeenCalled();
      expect(mockLogFallback).not.toHaveBeenCalled();
    });

    it('processes checkout session with expanded subscription object', async () => {
      const mockSubscription = {
        id: 'sub_expanded',
        status: 'active',
        customer: 'cus_456',
        items: { data: [{ price: { id: 'price_pro_yearly' } }] },
      } as unknown as Stripe.Subscription;

      mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);

      const context: WebhookContext = {
        event: {
          id: 'evt_456',
          type: 'checkout.session.completed',
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'cs_test_456',
              customer: 'cus_456',
              subscription: { id: 'sub_expanded' }, // Expanded subscription object
              metadata: { clerk_user_id: 'user_def456' },
            } as unknown as Stripe.Checkout.Session,
          },
        } as Stripe.Event,
        stripeEventId: 'evt_456',
        stripeEventTimestamp: new Date(),
      };

      const result = await handler.handle(context);

      expect(result.success).toBe(true);
      expect(mockStripeSubscriptionsRetrieve).toHaveBeenCalledWith(
        'sub_expanded'
      );
    });
  });

  describe('handle - customer ID fallback', () => {
    it('falls back to customer ID lookup when metadata is missing', async () => {
      const mockSubscription = {
        id: 'sub_no_meta',
        status: 'active',
        customer: 'cus_789',
        items: { data: [{ price: { id: 'price_pro_monthly' } }] },
      } as unknown as Stripe.Subscription;

      mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);
      mockGetUserIdFromStripeCustomer.mockResolvedValue('user_from_db');

      const context: WebhookContext = {
        event: {
          id: 'evt_789',
          type: 'checkout.session.completed',
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'cs_test_789',
              customer: 'cus_789',
              subscription: 'sub_no_meta',
              metadata: {}, // No clerk_user_id
            } as unknown as Stripe.Checkout.Session,
          },
        } as Stripe.Event,
        stripeEventId: 'evt_789',
        stripeEventTimestamp: new Date(),
      };

      const result = await handler.handle(context);

      expect(result.success).toBe(true);
      expect(mockLogFallback).toHaveBeenCalledWith(
        'No user ID in checkout session metadata',
        expect.objectContaining({ event: 'checkout.session.completed' })
      );
      expect(mockGetUserIdFromStripeCustomer).toHaveBeenCalledWith('cus_789');
      expect(mockUpdateUserBillingStatus).toHaveBeenCalledWith(
        expect.objectContaining({
          clerkUserId: 'user_from_db',
        })
      );
    });

    it('handles metadata with null clerk_user_id', async () => {
      const mockSubscription = {
        id: 'sub_null_meta',
        status: 'active',
        customer: 'cus_null',
        items: { data: [{ price: { id: 'price_standard' } }] },
      } as unknown as Stripe.Subscription;

      mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);
      mockGetUserIdFromStripeCustomer.mockResolvedValue('user_fallback');

      const context: WebhookContext = {
        event: {
          id: 'evt_null',
          type: 'checkout.session.completed',
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'cs_test_null',
              customer: 'cus_null',
              subscription: 'sub_null_meta',
              metadata: { clerk_user_id: null }, // Explicitly null
            } as unknown as Stripe.Checkout.Session,
          },
        } as Stripe.Event,
        stripeEventId: 'evt_null',
        stripeEventTimestamp: new Date(),
      };

      const result = await handler.handle(context);

      expect(result.success).toBe(true);
      expect(mockGetUserIdFromStripeCustomer).toHaveBeenCalled();
    });
  });

  describe('handle - error scenarios', () => {
    it('throws error when user cannot be identified (no metadata, no fallback)', async () => {
      mockGetUserIdFromStripeCustomer.mockResolvedValue(null);

      const context: WebhookContext = {
        event: {
          id: 'evt_no_user',
          type: 'checkout.session.completed',
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'cs_no_user',
              customer: 'cus_unknown',
              subscription: 'sub_123',
              metadata: {},
            } as unknown as Stripe.Checkout.Session,
          },
        } as Stripe.Event,
        stripeEventId: 'evt_no_user',
        stripeEventTimestamp: new Date(),
      };

      await expect(handler.handle(context)).rejects.toThrow(
        'Missing user ID in checkout session'
      );

      expect(mockCaptureCriticalError).toHaveBeenCalledWith(
        'Cannot identify user for checkout session',
        expect.any(Error),
        expect.objectContaining({
          route: '/api/stripe/webhooks',
          event: 'checkout.session.completed',
        })
      );
    });

    it('throws error when customer field is not a string and fallback is needed', async () => {
      const context: WebhookContext = {
        event: {
          id: 'evt_no_cus',
          type: 'checkout.session.completed',
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'cs_no_cus',
              customer: null, // No customer
              subscription: 'sub_123',
              metadata: {},
            } as unknown as Stripe.Checkout.Session,
          },
        } as Stripe.Event,
        stripeEventId: 'evt_no_cus',
        stripeEventTimestamp: new Date(),
      };

      await expect(handler.handle(context)).rejects.toThrow(
        'Missing user ID in checkout session'
      );

      // Should not attempt fallback lookup without customer ID
      expect(mockGetUserIdFromStripeCustomer).not.toHaveBeenCalled();
    });

    it('requires reconciliation (never a silent skip) when the subscription price ID is unknown', async () => {
      const mockSubscription = {
        id: 'sub_unknown_price',
        status: 'active',
        customer: 'cus_123',
        items: { data: [{ price: { id: 'price_unknown' } }] },
      } as unknown as Stripe.Subscription;

      mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);
      mockGetPlanFromPriceId.mockReturnValue(null); // Unknown price

      const context: WebhookContext = {
        event: {
          id: 'evt_unknown_price',
          type: 'checkout.session.completed',
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'cs_unknown_price',
              customer: 'cus_123',
              subscription: 'sub_unknown_price',
              metadata: { clerk_user_id: 'user_test' },
            } as unknown as Stripe.Checkout.Session,
          },
        } as Stripe.Event,
        stripeEventId: 'evt_unknown_price',
        stripeEventTimestamp: new Date(),
      };

      await expect(handler.handle(context)).rejects.toMatchObject({
        name: 'StripeReconciliationRequiredError',
        reason: 'unknown_price_id',
        context: expect.objectContaining({ priceIds: ['price_unknown'] }),
      });
      expect(mockUpdateUserBillingStatus).not.toHaveBeenCalled();
    });

    it('throws error when subscription has no price ID', async () => {
      const mockSubscription = {
        id: 'sub_no_price',
        status: 'active',
        customer: 'cus_123',
        items: { data: [] }, // No items
      } as unknown as Stripe.Subscription;

      mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);

      const context: WebhookContext = {
        event: {
          id: 'evt_no_price',
          type: 'checkout.session.completed',
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'cs_no_price',
              customer: 'cus_123',
              subscription: 'sub_no_price',
              metadata: { clerk_user_id: 'user_test' },
            } as unknown as Stripe.Checkout.Session,
          },
        } as Stripe.Event,
        stripeEventId: 'evt_no_price',
        stripeEventTimestamp: new Date(),
      };

      await expect(handler.handle(context)).rejects.toThrow(
        'No price ID in subscription'
      );
    });
  });

  describe('handle - one-time payment checkout', () => {
    it('skips processing for checkout sessions without subscription', async () => {
      const context: WebhookContext = {
        event: {
          id: 'evt_onetime',
          type: 'checkout.session.completed',
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'cs_onetime',
              customer: 'cus_123',
              subscription: null, // One-time payment, no subscription
              metadata: { clerk_user_id: 'user_onetime' },
            } as unknown as Stripe.Checkout.Session,
          },
        } as Stripe.Event,
        stripeEventId: 'evt_onetime',
        stripeEventTimestamp: new Date(),
      };

      const result = await handler.handle(context);

      expect(result.success).toBe(true);
      expect(result.skipped).toBe(true);
      expect(result.reason).toBe('checkout_session_has_no_subscription');

      // Should not retrieve subscription or update billing
      expect(mockStripeSubscriptionsRetrieve).not.toHaveBeenCalled();
      expect(mockUpdateUserBillingStatus).not.toHaveBeenCalled();
      expect(mockInvalidateBillingCache).not.toHaveBeenCalled();
    });
  });

  describe('handle - subscription status handling', () => {
    it('handles active subscription status', async () => {
      const mockSubscription = {
        id: 'sub_active',
        status: 'active',
        customer: 'cus_123',
        items: { data: [{ price: { id: 'price_pro' } }] },
      } as unknown as Stripe.Subscription;

      mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);

      const context: WebhookContext = {
        event: {
          id: 'evt_active',
          type: 'checkout.session.completed',
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'cs_active',
              customer: 'cus_123',
              subscription: 'sub_active',
              metadata: { clerk_user_id: 'user_active' },
            } as unknown as Stripe.Checkout.Session,
          },
        } as Stripe.Event,
        stripeEventId: 'evt_active',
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

    it('handles trialing subscription status', async () => {
      const mockSubscription = {
        id: 'sub_trial',
        status: 'trialing',
        customer: 'cus_456',
        items: { data: [{ price: { id: 'price_pro' } }] },
      } as unknown as Stripe.Subscription;

      mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);

      const context: WebhookContext = {
        event: {
          id: 'evt_trial',
          type: 'checkout.session.completed',
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'cs_trial',
              customer: 'cus_456',
              subscription: 'sub_trial',
              metadata: { clerk_user_id: 'user_trial' },
            } as unknown as Stripe.Checkout.Session,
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

    it('handles incomplete subscription status (downgrades)', async () => {
      const mockSubscription = {
        id: 'sub_incomplete',
        status: 'incomplete',
        customer: 'cus_789',
        items: { data: [{ price: { id: 'price_pro' } }] },
      } as unknown as Stripe.Subscription;

      mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);

      const context: WebhookContext = {
        event: {
          id: 'evt_incomplete',
          type: 'checkout.session.completed',
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'cs_incomplete',
              customer: 'cus_789',
              subscription: 'sub_incomplete',
              metadata: { clerk_user_id: 'user_incomplete' },
            } as unknown as Stripe.Checkout.Session,
          },
        } as Stripe.Event,
        stripeEventId: 'evt_incomplete',
        stripeEventTimestamp: new Date(),
      };

      const result = await handler.handle(context);

      expect(result.success).toBe(true);
      expect(mockUpdateUserBillingStatus).toHaveBeenCalledWith(
        expect.objectContaining({
          isPro: false,
        })
      );
      // No verified payment, no admission.
      expect(mockAdmitPaidUser).not.toHaveBeenCalled();
    });
  });

  describe('handle - checkout correlation (JOV-6444)', () => {
    const correlationMetadata = {
      clerk_user_id: 'user_correlated',
      claim_id: 'claim_abc',
      run_id: 'run_def',
      candidate_id: 'candidate_ghi',
      offer_version: 'launch-acquisition:premade-artist-profile:v1',
      first_touch: 'claim_invite',
    } as const;

    function buildCorrelatedContext(): WebhookContext {
      return {
        event: {
          id: 'evt_correlated',
          type: 'checkout.session.completed',
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'cs_correlated',
              customer: 'cus_correlated',
              subscription: 'sub_correlated',
              metadata: { ...correlationMetadata },
            } as unknown as Stripe.Checkout.Session,
          },
        } as Stripe.Event,
        stripeEventId: 'evt_correlated',
        stripeEventTimestamp: new Date(),
      };
    }

    it('persists session correlation into billing audit and paid_converted receipts', async () => {
      const mockSubscription = {
        id: 'sub_correlated',
        status: 'active',
        customer: 'cus_correlated',
        metadata: {
          clerk_user_id: 'user_correlated',
          claim_id: 'claim_abc',
          run_id: 'run_def',
        },
        items: { data: [{ price: { id: 'price_pro_monthly' } }] },
      } as unknown as Stripe.Subscription;

      mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);
      mockUpdateUserBillingStatus.mockResolvedValue({
        success: true,
        appUserId: 'app_user_correlated',
      });

      const result = await handler.handle(buildCorrelatedContext());

      expect(result.success).toBe(true);
      expect(mockUpdateUserBillingStatus).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: expect.objectContaining({
            claimId: 'claim_abc',
            runId: 'run_def',
            candidateId: 'candidate_ghi',
            offerVersion: 'launch-acquisition:premade-artist-profile:v1',
            firstTouch: 'claim_invite',
          }),
        })
      );
      expect(mockAttributeLeadPaidConversionByAppUserId).toHaveBeenCalledWith(
        'app_user_correlated',
        'sub_correlated',
        {
          claimId: 'claim_abc',
          runId: 'run_def',
          candidateId: 'candidate_ghi',
          offerVersion: 'launch-acquisition:premade-artist-profile:v1',
          firstTouch: 'claim_invite',
        }
      );
    });

    it('does not drop correlation when the webhook is replayed', async () => {
      const mockSubscription = {
        id: 'sub_correlated',
        status: 'active',
        customer: 'cus_correlated',
        metadata: { ...correlationMetadata },
        items: { data: [{ price: { id: 'price_pro_monthly' } }] },
      } as unknown as Stripe.Subscription;

      mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);
      mockUpdateUserBillingStatus.mockResolvedValue({
        success: true,
        appUserId: 'app_user_correlated',
      });

      const context = buildCorrelatedContext();
      await handler.handle(context);
      await handler.handle(context);

      expect(mockAttributeLeadPaidConversionByAppUserId).toHaveBeenCalledTimes(
        2
      );
      for (const call of mockAttributeLeadPaidConversionByAppUserId.mock
        .calls) {
        expect(call[2]).toEqual({
          claimId: 'claim_abc',
          runId: 'run_def',
          candidateId: 'candidate_ghi',
          offerVersion: 'launch-acquisition:premade-artist-profile:v1',
          firstTouch: 'claim_invite',
        });
      }
    });
  });

  describe('handle - paid outcome receipt (JOV-6166)', () => {
    it('fails closed when billing status persistence reports failure so Stripe retries', async () => {
      mockStripeSubscriptionsRetrieve.mockResolvedValue({
        id: 'sub_billing_fail',
        status: 'active',
        customer: 'cus_billing_fail',
        items: { data: [{ price: { id: 'price_pro' } }] },
      } as unknown as Stripe.Subscription);
      mockUpdateUserBillingStatus.mockResolvedValue({
        success: false,
        error: 'injected billing write failure',
        appUserId: 'user_billing_fail',
      });
      const context: WebhookContext = {
        event: {
          id: 'evt_billing_fail',
          type: 'checkout.session.completed',
          created: 1,
          data: {
            object: {
              id: 'cs_billing_fail',
              customer: 'cus_billing_fail',
              subscription: 'sub_billing_fail',
              metadata: { clerk_user_id: 'user_billing_fail' },
            } as unknown as Stripe.Checkout.Session,
          },
        } as Stripe.Event,
        stripeEventId: 'evt_billing_fail',
        stripeEventTimestamp: new Date(),
      };
      await expect(handler.handle(context)).rejects.toThrow(
        'Failed to update billing status: injected billing write failure'
      );
    });

    it('fails closed when paid_converted write throws so Stripe retries', async () => {
      const mockSubscription = {
        id: 'sub_receipt_fail',
        status: 'active',
        customer: 'cus_receipt',
        items: { data: [{ price: { id: 'price_pro' } }] },
      } as unknown as Stripe.Subscription;

      mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);
      mockUpdateUserBillingStatus.mockResolvedValue({
        success: true,
        appUserId: 'app_user_receipt',
      });
      mockAttributeLeadPaidConversionByAppUserId.mockRejectedValue(
        new Error('injected event-write failure')
      );

      const context: WebhookContext = {
        event: {
          id: 'evt_receipt_fail',
          type: 'checkout.session.completed',
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'cs_receipt_fail',
              customer: 'cus_receipt',
              subscription: 'sub_receipt_fail',
              metadata: { clerk_user_id: 'user_receipt' },
            } as unknown as Stripe.Checkout.Session,
          },
        } as Stripe.Event,
        stripeEventId: 'evt_receipt_fail',
        stripeEventTimestamp: new Date(),
      };

      await expect(handler.handle(context)).rejects.toThrow(
        'injected event-write failure'
      );

      expect(mockInvalidateBillingCache).toHaveBeenCalledTimes(1);
      expect(mockCaptureCriticalError).toHaveBeenCalledWith(
        'Lead paid conversion outcome receipt failed',
        expect.any(Error),
        expect.objectContaining({
          route: '/api/stripe/webhooks',
          event: 'checkout.session.completed',
          subscriptionId: 'sub_receipt_fail',
        })
      );
      expect(mockLoggerWarn).not.toHaveBeenCalledWith(
        'Failed to attribute lead paid conversion on checkout',
        expect.anything()
      );
    });
  });

  describe('handle - billing cache invalidation', () => {
    it('invalidates billing cache after successful processing', async () => {
      const mockSubscription = {
        id: 'sub_cache',
        status: 'active',
        customer: 'cus_cache',
        items: { data: [{ price: { id: 'price_pro' } }] },
      } as unknown as Stripe.Subscription;

      mockStripeSubscriptionsRetrieve.mockResolvedValue(mockSubscription);

      const context: WebhookContext = {
        event: {
          id: 'evt_cache',
          type: 'checkout.session.completed',
          created: Math.floor(Date.now() / 1000),
          data: {
            object: {
              id: 'cs_cache',
              customer: 'cus_cache',
              subscription: 'sub_cache',
              metadata: { clerk_user_id: 'user_cache' },
            } as unknown as Stripe.Checkout.Session,
          },
        } as Stripe.Event,
        stripeEventId: 'evt_cache',
        stripeEventTimestamp: new Date(),
      };

      await handler.handle(context);

      expect(mockInvalidateBillingCache).toHaveBeenCalledTimes(1);
    });
  });

  describe('singleton instance', () => {
    it('exports a singleton handler instance', () => {
      expect(checkoutSessionHandler).toBeInstanceOf(CheckoutSessionHandler);
      expect(checkoutSessionHandler.eventTypes).toContain(
        'checkout.session.completed'
      );
    });
  });
});
