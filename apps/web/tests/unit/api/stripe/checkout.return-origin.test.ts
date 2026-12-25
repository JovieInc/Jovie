import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as errorTracking from '@/lib/error-tracking';

const mockRecordArtistOfferStage = vi.hoisted(() => vi.fn());
vi.mock('@/lib/acquisition/artist-offer-funnel.server', () => ({
  recordArtistOfferStage: mockRecordArtistOfferStage,
}));

const mockRevenueFailure = vi.hoisted(() => vi.fn());
vi.mock('@/lib/observability/revenue-spine', () => ({
  captureRevenueSpineFailure: mockRevenueFailure,
}));

const mockGetCachedAuth = vi.hoisted(() => vi.fn());
const mockCreateCheckoutSession = vi.hoisted(() => vi.fn());
const mockCreateBillingPortalSession = vi.hoisted(() => vi.fn());
const mockEnsureStripeCustomer = vi.hoisted(() => vi.fn());
const mockGetActivePriceIds = vi.hoisted(() => vi.fn());
const mockGetPriceMappingDetails = vi.hoisted(() => vi.fn());
const mockIsMaxPlanEnabled = vi.hoisted(() => vi.fn());
const mockIsMaxPriceId = vi.hoisted(() => vi.fn());
const mockStripeSubscriptionsList = vi.hoisted(() => vi.fn());
const mockWithStripeRetry = vi.hoisted(() => vi.fn());
const _mockCaptureCriticalError = vi
  .spyOn(errorTracking, 'captureCriticalError')
  .mockResolvedValue(undefined);

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: mockGetCachedAuth,
}));

vi.mock(
  '@/lib/billing/price-lock.server',
  () => import('@/tests/fixtures/price-lock-list-mock')
);
vi.mock('@/lib/stripe/client', () => ({
  createCheckoutSession: mockCreateCheckoutSession,
  createBillingPortalSession: mockCreateBillingPortalSession,
  stripe: {
    subscriptions: {
      list: mockStripeSubscriptionsList,
    },
  },
}));

vi.mock('@/lib/stripe/customer-sync', () => ({
  ensureStripeCustomer: mockEnsureStripeCustomer,
}));

vi.mock('@/lib/stripe/config', () => ({
  getActivePriceIds: mockGetActivePriceIds,
  getPriceMappingDetails: mockGetPriceMappingDetails,
  isMaxPlanEnabled: mockIsMaxPlanEnabled,
  isMaxPriceId: mockIsMaxPriceId,
  PRICE_MAPPINGS: {
    price_123: {
      priceId: 'price_123',
      plan: 'standard',
      amount: 500,
      currency: 'usd',
      interval: 'month',
      description: 'Standard Monthly',
    },
  },
}));

vi.mock('@/lib/stripe/retry', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/stripe/retry')>();
  return {
    ...actual,
    withStripeRetry: mockWithStripeRetry,
  };
});

import { POST } from '@/app/api/stripe/checkout/route';
import { stubCheckoutClaimState } from '@/tests/fixtures/checkout-claim-state';

describe('onboarding checkout return origin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubCheckoutClaimState();
    mockIsMaxPlanEnabled.mockReturnValue(true);
    mockIsMaxPriceId.mockReturnValue(false);
    mockGetActivePriceIds.mockReturnValue(['price_123']);
    mockGetPriceMappingDetails.mockReturnValue({
      priceId: 'price_123',
      plan: 'standard',
      amount: 500,
      currency: 'usd',
      interval: 'month',
      description: 'Standard Monthly',
    });
    mockEnsureStripeCustomer.mockResolvedValue({
      success: true,
      customerId: 'cus_123',
    });
    mockStripeSubscriptionsList.mockResolvedValue({ data: [] });
    mockWithStripeRetry.mockImplementation((_operation, fn) => fn());
  });

  it('keeps external returnTo from escaping the canonical origin', async () => {
    mockGetCachedAuth.mockResolvedValue({ userId: 'user_123' });
    mockCreateCheckoutSession.mockResolvedValue({
      id: 'cs_hostile',
      url: 'https://checkout.stripe.com/pay',
    });
    const response = await POST(
      new NextRequest('https://jov.ie/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          priceId: 'price_123',
          source: 'onboarding',
          humanConfirmed: true,
          returnTo: 'https://evil.example/steal',
        }),
      })
    );
    expect(response.status).toBe(200);
    const [call] = mockCreateCheckoutSession.mock.calls.at(-1) ?? [];
    expect(new URL(call.successUrl).origin).toBe('https://jov.ie');
    expect(new URL(call.cancelUrl).origin).toBe('https://jov.ie');
  });
});
