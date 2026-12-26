/**
 * C(pay) mutation survivor kills for POST/GET /api/stripe/checkout.
 * Colocated so mutation-diff --max-tests 4 ranks this suite first.
 * Production sources unchanged; ≤8 vi.mock; size-500 bounded.
 */

import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as errorTracking from '@/lib/error-tracking';
import { logger } from '@/lib/utils/logger';

const mockGetCachedAuth = vi.hoisted(() => vi.fn());
const mockCreateCheckoutSession = vi.hoisted(() => vi.fn());
const mockCreateBillingPortalSession = vi.hoisted(() => vi.fn());
const mockEnsureStripeCustomer = vi.hoisted(() => vi.fn());
const mockGetActivePriceIds = vi.hoisted(() => vi.fn());
const mockGetPriceMappingDetails = vi.hoisted(() => vi.fn());
const mockIsMaxPlanEnabled = vi.hoisted(() => vi.fn());
const mockIsMaxPriceId = vi.hoisted(() => vi.fn());
const mockStripeSubscriptionsList = vi.hoisted(() => vi.fn());
const mockResolveCheckoutPriceForUser = vi.hoisted(() => vi.fn());
const mockTrackServerEvent = vi.hoisted(() => vi.fn());
const mockRecordArtistOfferStage = vi.hoisted(() => vi.fn());

vi.mock('@/lib/acquisition/artist-offer-funnel.server', () => ({
  recordArtistOfferStage: mockRecordArtistOfferStage,
}));
vi.mock('@/lib/observability/revenue-spine', () => ({
  captureRevenueSpineFailure: vi.fn(),
}));
vi.mock('@/lib/auth/cached', () => ({ getCachedAuth: mockGetCachedAuth }));
vi.mock('@/lib/billing/price-lock.server', () => ({
  resolveCheckoutPriceForUser: mockResolveCheckoutPriceForUser,
}));
vi.mock('@/lib/stripe/client', () => ({
  createCheckoutSession: mockCreateCheckoutSession,
  createBillingPortalSession: mockCreateBillingPortalSession,
  stripe: { subscriptions: { list: mockStripeSubscriptionsList } },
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
vi.mock('@/lib/server-analytics', () => ({
  trackServerEvent: mockTrackServerEvent,
}));

vi.spyOn(errorTracking, 'captureCriticalError').mockResolvedValue(undefined);

import { stubCheckoutClaimState } from '@/tests/fixtures/checkout-claim-state';
import { GET, POST } from './route';

const LIST_LOCK = {
  plan: 'pro',
  priceVersionId: 'pro-2026-10-20-m12',
  currency: 'usd',
  monthlyAmountCents: 1200,
  yearlyAmountCents: null,
  stripePriceIdMonthly: 'price_123',
  stripePriceIdYearly: null,
  source: 'signup',
  lockedAt: '2026-10-29T00:00:00.000Z',
};

function post(body: Record<string, unknown>, cookie?: string) {
  return POST(
    new NextRequest('http://localhost/api/stripe/checkout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: JSON.stringify(body),
    })
  );
}

describe('checkout route survivor kills', () => {
  const loggerInfo = vi.spyOn(logger, 'info');

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    stubCheckoutClaimState();
    mockGetCachedAuth.mockResolvedValue({ userId: 'user_123' });
    mockIsMaxPlanEnabled.mockReturnValue(true);
    mockIsMaxPriceId.mockReturnValue(false);
    mockGetActivePriceIds.mockReturnValue(['price_123', 'price_locked']);
    mockGetPriceMappingDetails.mockReturnValue({
      priceId: 'price_123',
      plan: 'standard',
      amount: 500,
      currency: 'usd',
      interval: 'month',
      description: 'Standard Monthly',
    });
    mockResolveCheckoutPriceForUser.mockImplementation(
      async (_userId: string, priceId: string) => ({
        decision: { kind: 'list', priceId },
        lock: LIST_LOCK,
      })
    );
    mockEnsureStripeCustomer.mockResolvedValue({
      success: true,
      customerId: 'cus_123',
    });
    mockStripeSubscriptionsList.mockResolvedValue({ data: [] });
    mockCreateCheckoutSession.mockResolvedValue({
      id: 'cs_kill',
      url: 'https://checkout.stripe.com/pay/cs_kill',
    });
    mockCreateBillingPortalSession.mockResolvedValue({
      id: 'bps_kill',
      url: 'https://billing.stripe.com/session/bps_kill',
    });
    mockTrackServerEvent.mockResolvedValue({ ok: true });
  });

  it('rejects GET with 405 and no-store Method not allowed body', async () => {
    const response = await GET();
    expect(response.status).toBe(405);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ error: 'Method not allowed' });
  });

  it('rejects non-string and empty priceId before lock resolution', async () => {
    expect((await post({ priceId: 12345 })).status).toBe(400);
    expect((await post({ priceId: '' })).status).toBe(400);
    expect(mockResolveCheckoutPriceForUser).not.toHaveBeenCalled();
  });

  it('allows non-max prices when Max is disabled (&& not ||)', async () => {
    mockIsMaxPlanEnabled.mockReturnValue(false);
    mockIsMaxPriceId.mockReturnValue(false);

    const response = await post({ priceId: 'price_123' });
    expect(response.status).toBe(200);
    expect(mockCreateCheckoutSession).toHaveBeenCalled();
  });

  it('throws when customer ensure fails even if a stale customerId is present', async () => {
    mockEnsureStripeCustomer.mockResolvedValue({
      success: false,
      customerId: 'cus_stale',
      error: 'Failed to create or retrieve customer',
    });

    const response = await post({ priceId: 'price_123' });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
  });

  it('falls back to Failed to create customer when ensure omits error', async () => {
    vi.stubEnv('E2E_TEST_MODE', '1');
    mockEnsureStripeCustomer.mockResolvedValue({
      success: true,
      customerId: undefined,
    });

    const response = await post({ priceId: 'price_123' });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: 'Failed to create checkout session: Failed to create customer',
    });
  });

  it('returns portal session payload when already subscribed', async () => {
    mockStripeSubscriptionsList.mockResolvedValue({
      data: [
        {
          status: 'active',
          items: { data: [{ price: { id: 'price_other' } }] },
        },
      ],
    });

    const response = await post({ priceId: 'price_123' });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      sessionId: 'bps_kill',
      url: 'https://billing.stripe.com/session/bps_kill',
      alreadySubscribed: true,
      planChangeRequired: true,
    });
    expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
    expect(mockCreateBillingPortalSession).toHaveBeenCalled();
  });

  it('skips subscription check when no plan can be resolved', async () => {
    mockGetPriceMappingDetails.mockReturnValue(null);

    const response = await post({ priceId: 'price_123' });
    expect(response.status).toBe(200);
    expect(mockStripeSubscriptionsList).not.toHaveBeenCalled();
    expect(mockCreateCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({ plan: undefined })
    );
  });

  it('uses locked decision plan when mapping is missing', async () => {
    mockResolveCheckoutPriceForUser.mockResolvedValue({
      decision: {
        kind: 'locked',
        priceId: 'price_locked',
        plan: 'pro',
        expectation: {
          amountCents: 1200,
          currency: 'usd',
          interval: 'month',
        },
        substituted: false,
      },
      lock: LIST_LOCK,
    });
    mockGetPriceMappingDetails.mockReturnValue(null);

    const response = await post({ priceId: 'price_123' });
    expect(response.status).toBe(200);
    expect(mockCreateCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        priceId: 'price_locked',
        plan: 'pro',
        lockedPrice: {
          amountCents: 1200,
          currency: 'usd',
          interval: 'month',
        },
      })
    );
  });

  it('logs substituted lock replacement only when locked+substituted', async () => {
    mockResolveCheckoutPriceForUser.mockResolvedValue({
      decision: {
        kind: 'locked',
        priceId: 'price_locked',
        plan: 'pro',
        expectation: {
          amountCents: 1200,
          currency: 'usd',
          interval: 'month',
        },
        substituted: true,
      },
      lock: LIST_LOCK,
    });
    mockGetPriceMappingDetails.mockReturnValue({
      priceId: 'price_locked',
      plan: 'pro',
      amount: 1200,
      currency: 'usd',
      interval: 'month',
      description: 'Locked',
    });

    expect((await post({ priceId: 'price_123' })).status).toBe(200);
    expect(loggerInfo).toHaveBeenCalledWith(
      'Checkout price replaced by price lock',
      expect.objectContaining({
        userId: 'user_123',
        requestedPriceId: 'price_123',
        chargedPriceId: 'price_locked',
        priceVersionId: LIST_LOCK.priceVersionId,
      })
    );

    loggerInfo.mockClear();
    mockResolveCheckoutPriceForUser.mockResolvedValue({
      decision: {
        kind: 'locked',
        priceId: 'price_locked',
        plan: 'pro',
        expectation: {
          amountCents: 1200,
          currency: 'usd',
          interval: 'month',
        },
        substituted: false,
      },
      lock: LIST_LOCK,
    });
    expect((await post({ priceId: 'price_123' })).status).toBe(200);
    expect(loggerInfo).not.toHaveBeenCalledWith(
      'Checkout price replaced by price lock',
      expect.anything()
    );
  });

  it('requires onboarding source AND claim cookie for claim return URLs', async () => {
    const onboardingOnly = await post({
      priceId: 'price_123',
      source: 'onboarding',
      returnTo: '/chat?from=onboarding',
    });
    expect(onboardingOnly.status).toBe(200);
    const [onboardingCall] = mockCreateCheckoutSession.mock.calls.at(-1) ?? [];
    expect(onboardingCall.cancelUrl).toMatch(/upgrade=cancel/);
    expect(onboardingCall.cancelUrl).not.toMatch(/checkout_canceled/);
    expect(onboardingCall.idempotencyKey).not.toContain(':claim:');

    mockCreateCheckoutSession.mockClear();
    const cookieOnly = await post({ priceId: 'price_123' }, 'jv_claim_flow=1');
    expect(cookieOnly.status).toBe(200);
    const [cookieCall] = mockCreateCheckoutSession.mock.calls.at(-1) ?? [];
    expect(cookieCall.idempotencyKey).not.toContain(':claim:');
    expect(cookieCall.cancelUrl).toMatch(
      /\/billing\/cancel\?attempt=[a-f0-9]{32}$/
    );
  });

  it('buckets idempotency with Date.now() / (5 * 60 * 1000)', async () => {
    const now = 1_700_000_123_456;
    vi.setSystemTime(now);

    expect((await post({ priceId: 'price_123' })).status).toBe(200);
    const [call] = mockCreateCheckoutSession.mock.calls.at(-1) ?? [];
    const bucket = Math.floor(now / (5 * 60 * 1000));
    expect(call.idempotencyKey).toBe(
      `checkout:user_123:price_123:default:${bucket}`
    );
  });

  it('prefers public app URL over localhost fallback', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.test');

    expect((await post({ priceId: 'price_123' })).status).toBe(200);
    const [call] = mockCreateCheckoutSession.mock.calls.at(-1) ?? [];
    expect(call.successUrl.startsWith('https://app.example.test/')).toBe(true);
    expect(call.cancelUrl.startsWith('https://app.example.test/')).toBe(true);
  });

  it('records checkout_initiated with source default when omitted', async () => {
    expect((await post({ priceId: 'price_123' })).status).toBe(200);
    expect(mockTrackServerEvent).toHaveBeenCalledWith(
      'checkout_initiated',
      expect.objectContaining({
        checkoutSessionId: 'cs_kill',
        plan: 'standard',
        source: 'default',
      }),
      undefined,
      { eventIdentity: 'checkout:cs_kill' }
    );
  });

  it('passes onboarding returnTo only when source is onboarding', async () => {
    expect(
      (
        await post({
          priceId: 'price_123',
          source: 'youtube_thumbnails',
          returnTo: '/chat?from=onboarding',
        })
      ).status
    ).toBe(200);
    const [thumbCall] = mockCreateCheckoutSession.mock.calls.at(-1) ?? [];
    expect(thumbCall.successUrl).toMatch(
      /\/billing\/youtube-thumbnails\/success/
    );
    expect(thumbCall.successUrl).not.toContain('from=onboarding');

    mockCreateCheckoutSession.mockClear();
    expect(
      (
        await post({
          priceId: 'price_123',
          source: 'onboarding',
          returnTo: '/app/chat?from=onboarding',
        })
      ).status
    ).toBe(200);
    const [onboardingCall] = mockCreateCheckoutSession.mock.calls.at(-1) ?? [];
    expect(onboardingCall.cancelUrl).toContain('/chat?from=onboarding');
    expect(onboardingCall.successUrl).toContain(
      '/billing/success?session_id={CHECKOUT_SESSION_ID}'
    );
  });
});
