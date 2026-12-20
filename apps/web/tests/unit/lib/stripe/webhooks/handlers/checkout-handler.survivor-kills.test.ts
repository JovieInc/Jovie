/**
 * C(pay) mutation survivor kills for CheckoutSessionHandler.
 * Kept separate from the critical suite so size-500 growth stays bounded.
 * Post-activation side effects are stubbed so this file stays ≤8 vi.mock.
 */

import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockStripeSubscriptionsRetrieve,
  mockGetUserIdFromStripeCustomer,
  mockInvalidateBillingCache,
  mockUpdateUserBillingStatus,
  mockGetPlanFromPriceId,
  mockCaptureCriticalError,
  mockLogFallback,
  mockRunActiveSubscriptionPostEffects,
} = vi.hoisted(() => ({
  mockStripeSubscriptionsRetrieve: vi.fn(),
  mockGetUserIdFromStripeCustomer: vi.fn(),
  mockInvalidateBillingCache: vi.fn(),
  mockUpdateUserBillingStatus: vi.fn(),
  mockGetPlanFromPriceId: vi.fn(),
  mockCaptureCriticalError: vi.fn(),
  mockLogFallback: vi.fn(),
  mockRunActiveSubscriptionPostEffects: vi.fn(),
}));

// The duplicate-subscription guard has its own suite
// (checkout-handler.duplicate-subscription.test.ts).
vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    subscriptions: {
      // The duplicate-subscription guard lists the customer's subscriptions.
      list: vi.fn().mockResolvedValue({ data: [] }),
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

vi.mock('@/lib/stripe/webhooks/post-activation', async importOriginal => {
  const actual = await importOriginal();
  return {
    ...(actual as object),
    runActiveSubscriptionPostEffects: mockRunActiveSubscriptionPostEffects,
  };
});

vi.mock('@/lib/observability/build-info', () => ({
  getDeployedBuildInfo: vi.fn().mockResolvedValue({ sha: 'test' }),
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

import { CheckoutSessionHandler } from '@/lib/stripe/webhooks/handlers/checkout-handler';
import type { WebhookContext } from '@/lib/stripe/webhooks/types';

function ctx(
  session: Record<string, unknown>,
  id = 'evt_kill'
): WebhookContext {
  return {
    event: {
      id,
      type: 'checkout.session.completed',
      created: Math.floor(Date.now() / 1000),
      data: { object: session as unknown as Stripe.Checkout.Session },
    } as Stripe.Event,
    stripeEventId: id,
    stripeEventTimestamp: new Date(),
  };
}

describe('CheckoutSessionHandler survivor kills', () => {
  const handler = new CheckoutSessionHandler();

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPlanFromPriceId.mockReturnValue('standard');
    mockUpdateUserBillingStatus.mockResolvedValue({
      success: true,
      appUserId: 'app_user_default',
    });
    mockInvalidateBillingCache.mockResolvedValue(undefined);
    mockRunActiveSubscriptionPostEffects.mockResolvedValue(undefined);
  });

  it('falls back when session metadata itself is null', async () => {
    mockStripeSubscriptionsRetrieve.mockResolvedValue({
      id: 'sub_meta_null',
      status: 'active',
      customer: 'cus_meta_null',
      items: { data: [{ price: { id: 'price_pro_monthly' } }] },
    });
    mockGetUserIdFromStripeCustomer.mockResolvedValue('user_from_null_meta');

    const result = await handler.handle(
      ctx({
        id: 'cs_meta_null',
        customer: 'cus_meta_null',
        subscription: 'sub_meta_null',
        metadata: null,
      })
    );

    expect(result.success).toBe(true);
    expect(mockGetUserIdFromStripeCustomer).toHaveBeenCalledWith(
      'cus_meta_null'
    );
  });

  it('captures the Missing user ID error text when identity cannot be resolved', async () => {
    mockGetUserIdFromStripeCustomer.mockResolvedValue(null);

    await expect(
      handler.handle(
        ctx({
          id: 'cs_no_user',
          customer: 'cus_unknown',
          subscription: 'sub_123',
          metadata: {},
        })
      )
    ).rejects.toThrow('Missing user ID in checkout session');

    expect(mockCaptureCriticalError).toHaveBeenCalledWith(
      'Cannot identify user for checkout session',
      expect.objectContaining({
        message: 'Missing user ID in checkout session',
      }),
      expect.objectContaining({
        route: '/api/stripe/webhooks',
        event: 'checkout.session.completed',
      })
    );
  });

  it('invalidates with the webhook user id when appUserId is omitted on inactive subs', async () => {
    mockStripeSubscriptionsRetrieve.mockResolvedValue({
      id: 'sub_cache_fallback',
      status: 'incomplete',
      customer: 'cus_cache_fallback',
      items: { data: [{ price: { id: 'price_pro' } }] },
    });
    mockUpdateUserBillingStatus.mockResolvedValue({
      success: true,
      appUserId: undefined,
    });

    await handler.handle(
      ctx({
        id: 'cs_cache_fallback',
        customer: 'cus_cache_fallback',
        subscription: 'sub_cache_fallback',
        metadata: { clerk_user_id: 'user_cache_fallback' },
      })
    );

    expect(mockInvalidateBillingCache).toHaveBeenCalledWith(
      'user_cache_fallback'
    );
  });

  it('fails closed when an active billing update omits the canonical app user id', async () => {
    mockStripeSubscriptionsRetrieve.mockResolvedValue({
      id: 'sub_missing_app',
      status: 'active',
      customer: 'cus_missing_app',
      items: { data: [{ price: { id: 'price_pro' } }] },
    });
    mockUpdateUserBillingStatus.mockResolvedValue({
      success: true,
      appUserId: undefined,
    });

    await expect(
      handler.handle(
        ctx({
          id: 'cs_missing_app',
          customer: 'cus_missing_app',
          subscription: 'sub_missing_app',
          metadata: { clerk_user_id: 'user_missing_app' },
        })
      )
    ).rejects.toThrow('Billing update omitted canonical app user ID');
  });
});
