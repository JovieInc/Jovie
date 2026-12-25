import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
const mockCaptureCriticalError = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: mockGetCachedAuth,
}));
vi.mock(
  '@/lib/billing/price-lock.server',
  () => import('@/tests/fixtures/price-lock-list-mock')
);

vi.mock('@/lib/error-tracking', async () => {
  // parseJsonBody uses captureError/captureWarning internally — we only want
  // to spy on captureCriticalError (the fatal pager), so preserve the rest.
  const actual = await vi.importActual<typeof import('@/lib/error-tracking')>(
    '@/lib/error-tracking'
  );
  return {
    ...actual,
    captureCriticalError: mockCaptureCriticalError,
  };
});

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

import { POST } from '@/app/api/stripe/checkout/route';
import { stubCheckoutClaimState } from '@/tests/fixtures/checkout-claim-state';

describe('In-app checkout return routing', () => {
  afterEach(() => vi.unstubAllEnvs());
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
    mockGetCachedAuth.mockResolvedValue({ userId: 'user_123' });
  });

  it('returns a TEST purchase to the exact runtime Preview, ignoring spoofed forward headers', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('VERCEL_URL', 'jovie-exact123-jovie.vercel.app');
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture');
    mockCreateCheckoutSession.mockResolvedValue({
      id: 'cs_test_preview',
      url: 'https://checkout.stripe.com/c/pay/cs_test_preview',
    });
    const request = new NextRequest(
      'https://jovie-exact123-jovie.vercel.app/api/stripe/checkout',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-host': 'evil.example',
        },
        body: JSON.stringify({
          priceId: 'price_123',
          source: 'in_app',
          returnTo: '/app/tasks',
          humanConfirmed: true,
        }),
      }
    );
    expect((await POST(request)).status).toBe(200);
    expect(mockCreateCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        successUrl: 'https://jovie-exact123-jovie.vercel.app/app/tasks',
        cancelUrl: 'https://jovie-exact123-jovie.vercel.app/app/tasks',
      })
    );
  });
  it('binds the default cancel return to the checkout created for that browser', async () => {
    mockCreateCheckoutSession.mockResolvedValue({
      id: 'cs_test_fixture',
      url: 'https://checkout.stripe.com/c/pay/cs_test_fixture',
    });
    const response = await POST(
      new NextRequest('http://localhost/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ priceId: 'price_123', humanConfirmed: true }),
      })
    );
    expect(response.status).toBe(200);
    const args = mockCreateCheckoutSession.mock.calls.at(-1)?.[0];
    const url = new URL(args.cancelUrl);
    expect(url.pathname).toBe('/billing/cancel');
    const attempt = url.searchParams.get('attempt');
    expect(attempt).toMatch(/^[a-f0-9]{24}$/u);
    expect(response.headers.get('Set-Cookie')).toContain(
      `jovie_checkout_cancel_${attempt}=cs_test_fixture`
    );
    expect(response.headers.get('Set-Cookie')).toContain('HttpOnly');
  });

  it('returns in-app upgrades to their screen without claiming entitlement', async () => {
    mockGetCachedAuth.mockResolvedValue({ userId: 'user_123' });
    mockCreateCheckoutSession.mockResolvedValue({
      id: 'cs_in_app',
      url: 'https://checkout.stripe.com/pay/cs_in_app',
    });
    const makeRequest = (returnTo: string) =>
      new NextRequest('http://localhost/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          priceId: 'price_123',
          source: 'in_app',
          returnTo,
          humanConfirmed: true,
        }),
      });
    expect((await POST(makeRequest('/app/releases?release=123'))).status).toBe(
      200
    );
    const first = mockCreateCheckoutSession.mock.calls.at(-1)?.[0];
    expect(first.successUrl).toMatch(/\/app\/releases\?release=123$/);
    expect(first.cancelUrl).toBe(first.successUrl);
    expect((await POST(makeRequest('/app/profiles'))).status).toBe(200);
    expect(
      mockCreateCheckoutSession.mock.calls.at(-1)?.[0].idempotencyKey
    ).not.toBe(first.idempotencyKey);
    expect((await POST(makeRequest('//evil.test'))).status).toBe(200);
    expect(mockCreateCheckoutSession.mock.calls.at(-1)?.[0].successUrl).toMatch(
      /\/app$/
    );
  });

  it('carries a saved chat thread through the receipt and returns directly on cancel', async () => {
    const threadId = 'e2346d43-612a-4adc-8771-8bff98aa33c4';
    mockCreateCheckoutSession.mockResolvedValue({
      id: 'cs_chat',
      url: 'https://checkout.stripe.com/pay/cs_chat',
    });
    const request = new NextRequest('http://localhost/api/stripe/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        priceId: 'price_123',
        source: 'in_app',
        returnTo: `/app/chat/${threadId}?panel=profile`,
        humanConfirmed: true,
      }),
    });

    expect((await POST(request)).status).toBe(200);
    const [checkout] = mockCreateCheckoutSession.mock.calls[0];
    expect(checkout.returnChatThreadId).toBe(threadId);
    expect(checkout.successUrl).toContain(
      '/billing/success?session_id={CHECKOUT_SESSION_ID}'
    );
    expect(new URL(checkout.cancelUrl).pathname).toBe(`/app/chat/${threadId}`);
    expect(new URL(checkout.cancelUrl).search).toBe('?panel=profile');
  });

  it('shows a verified receipt after checkout from an unpublished onboarding profile', async () => {
    mockGetCachedAuth.mockResolvedValue({ userId: 'user_123' });
    mockCreateCheckoutSession.mockResolvedValue({
      id: 'cs_draft',
      url: 'https://checkout.stripe.com/pay/cs_draft',
    });

    const request = new NextRequest('http://localhost/api/stripe/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        priceId: 'price_123',
        source: 'onboarding',
        humanConfirmed: true,
        showBillingReceipt: true,
      }),
    });

    expect((await POST(request)).status).toBe(200);
    expect(mockCreateCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        successUrl: expect.stringContaining(
          '/billing/success?session_id={CHECKOUT_SESSION_ID}'
        ),
        cancelUrl: expect.stringContaining('upgrade=cancel'),
        idempotencyKey: expect.stringContaining(':onboarding-receipt:'),
      })
    );
  });
});
