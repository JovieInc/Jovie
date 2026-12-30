/**
 * C(pay) checkout route survivor kills — auth, pricing gates, routing errors.
 * Sibling of route.survivor-kills.test.ts (size-500 split).
 */

import * as Sentry from '@sentry/nextjs';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildAgentHandoffDiscovery } from '@/lib/acquisition/agent-handoff';
import { AGENT_INTENT_QUERY } from '@/lib/acquisition/agent-intent';
import { CLAIM_FLOW_COOKIE } from '@/lib/claim/artist-offer-claim';
import * as errorTracking from '@/lib/error-tracking';
import { ACQUISITION_COOKIE_NAME } from '@/lib/tracking/consent';
import { logger } from '@/lib/utils/logger';
import { supportedAgentDecision } from '@/tests/fixtures/agent-handoff';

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
const mockCaptureRevenueSpineFailure = vi.hoisted(() => vi.fn());
const FIXED_NOW = new Date('2026-10-29T12:00:00.000Z');

vi.mock('@/lib/acquisition/artist-offer-funnel.server', () => ({
  recordArtistOfferStage: mockRecordArtistOfferStage,
}));
vi.mock('@/lib/observability/revenue-spine', () => ({
  captureRevenueSpineFailure: mockCaptureRevenueSpineFailure,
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
const sentryBreadcrumb = vi
  .spyOn(Sentry, 'addBreadcrumb')
  .mockImplementation(() => 0);

import { stubCheckoutClaimState } from '@/tests/fixtures/checkout-claim-state';
import { POST } from './route';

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

async function agentRequest(body: Record<string, unknown>) {
  vi.stubEnv('ACQUISITION_FIRST_TOUCH_SECRET', 'checkout-survivor-signing-key');
  const capturedAt = FIXED_NOW;
  const discovery = await buildAgentHandoffDiscovery(
    supportedAgentDecision(capturedAt),
    capturedAt
  );
  const url = new URL(discovery.handoffUrl as string);
  const token = url.searchParams.get(AGENT_INTENT_QUERY) as string;
  return new NextRequest('http://localhost/api/stripe/checkout', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: `jovie_first_touch=${token}`,
    },
    body: JSON.stringify(body),
  });
}

describe('checkout route survivor kills (gates)', () => {
  const loggerInfo = vi.spyOn(logger, 'info');

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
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

  it('rejects unauthenticated requests with Unauthorized', async () => {
    mockGetCachedAuth.mockResolvedValue({ userId: null });
    const response = await post({ priceId: 'price_123' });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
    expect(mockGetCachedAuth).toHaveBeenCalledWith({ session: 'fresh' });
  });

  it('rejects missing priceId with Invalid price ID', async () => {
    const response = await post({});
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Invalid price ID' });
  });

  it('passes normalized lowercase referral codes and drops invalid codes', async () => {
    expect(
      (await post({ priceId: 'price_123', referralCode: '  Ref-Ab9  ' })).status
    ).toBe(200);
    expect(mockCreateCheckoutSession.mock.calls.at(-1)?.[0].referralCode).toBe(
      'ref-ab9'
    );

    mockCreateCheckoutSession.mockClear();
    expect(
      (await post({ priceId: 'price_123', referralCode: 'ab' })).status
    ).toBe(200);
    expect(mockCreateCheckoutSession.mock.calls.at(-1)?.[0].referralCode).toBe(
      undefined
    );

    mockCreateCheckoutSession.mockClear();
    expect(
      (await post({ priceId: 'price_123', referralCode: '-bad-ref' })).status
    ).toBe(200);
    expect(mockCreateCheckoutSession.mock.calls.at(-1)?.[0].referralCode).toBe(
      undefined
    );
  });

  it('returns Billing is temporarily unavailable when no active prices exist', async () => {
    mockGetActivePriceIds.mockReturnValue([]);
    const response = await post({ priceId: 'price_123' });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: 'Billing is temporarily unavailable',
    });
    expect(mockCaptureRevenueSpineFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        reportingOwner: 'checkout-route',
        stage: 'checkout',
        failureCode: 'configuration_missing',
        severity: 'blocked',
        userId: 'user_123',
      })
    );
    expect(sentryBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'billing',
        message: 'Price validation',
        level: 'info',
        data: expect.objectContaining({
          requestedPriceId: 'price_123',
          activePriceIdCount: 0,
        }),
      })
    );
  });

  it('rejects list prices that are not in the active allowlist', async () => {
    mockGetActivePriceIds.mockReturnValue(['price_other']);
    const response = await post({ priceId: 'price_123' });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Invalid price ID' });
  });

  it('skips allowlist validation for locked charged prices', async () => {
    mockGetActivePriceIds.mockReturnValue(['price_other']);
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
    mockGetPriceMappingDetails.mockReturnValue({
      priceId: 'price_locked',
      plan: 'pro',
      amount: 1200,
      currency: 'usd',
      interval: 'month',
      description: 'Locked',
    });

    expect((await post({ priceId: 'price_123' })).status).toBe(200);
    expect(mockCreateCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({ priceId: 'price_locked' })
    );
  });

  it('blocks Max checkout when the plan is disabled', async () => {
    mockIsMaxPlanEnabled.mockReturnValue(false);
    mockIsMaxPriceId.mockReturnValue(true);
    mockGetActivePriceIds.mockReturnValue(['price_123', 'price_max']);

    const response = await post({ priceId: 'price_max' });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'Max plan is not currently available',
    });
    expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
  });

  it('requires humanConfirmed before agent-intent checkout', async () => {
    const response = await POST(await agentRequest({ priceId: 'price_123' }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'Confirm the purchase before starting checkout',
    });
    expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
  });

  it('rejects agent-intent checkout when the resolved plan is not pro', async () => {
    mockGetPriceMappingDetails.mockReturnValue({
      priceId: 'price_123',
      plan: 'standard',
      amount: 500,
      currency: 'usd',
      interval: 'month',
      description: 'Standard Monthly',
    });
    const response = await POST(
      await agentRequest({ priceId: 'price_123', humanConfirmed: true })
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'Invalid price for the selected offer',
    });
  });

  it('routes claim onboarding checkout to claim cancel URLs and claim idempotency', async () => {
    const cookie = `${CLAIM_FLOW_COOKIE}=1`;
    const response = await post(
      {
        priceId: 'price_123',
        source: 'onboarding',
        returnTo: '/chat?from=onboarding',
      },
      cookie
    );
    expect(response.status).toBe(200);
    const [call] = mockCreateCheckoutSession.mock.calls.at(-1) ?? [];
    expect(call.cancelUrl).toMatch(/checkout_canceled/);
    expect(call.idempotencyKey).toContain(':claim:');
    expect(call.successUrl).toContain('/billing/success?session_id=');
  });

  it('carries in_app chat threads through checkout session args', async () => {
    const threadId = 'e2346d43-612a-4adc-8771-8bff98aa33c4';
    const response = await post({
      priceId: 'price_123',
      source: 'in_app',
      returnTo: `/app/chat/${threadId}?panel=profile`,
    });
    expect(response.status).toBe(200);
    const [call] = mockCreateCheckoutSession.mock.calls.at(-1) ?? [];
    expect(call.returnChatThreadId).toBe(threadId);
    expect(call.successUrl).toContain(
      '/billing/success?session_id={CHECKOUT_SESSION_ID}'
    );
    expect(mockTrackServerEvent).toHaveBeenCalledWith(
      'checkout_initiated',
      expect.objectContaining({ source: 'in_app' }),
      undefined,
      expect.any(Object)
    );
  });

  it('uses onboarding-receipt idempotency when showBillingReceipt is true', async () => {
    const response = await post({
      priceId: 'price_123',
      source: 'onboarding',
      returnTo: '/chat?from=onboarding',
      showBillingReceipt: true,
    });
    expect(response.status).toBe(200);
    const [call] = mockCreateCheckoutSession.mock.calls.at(-1) ?? [];
    expect(call.idempotencyKey).toContain(':onboarding-receipt:');
    expect(call.successUrl).toContain('/billing/success?session_id=');
  });

  it('embeds acquisition correlation into the idempotency key', async () => {
    const acquisitionId = '7f5bb735-8e88-4d78-ae32-5228cc12a8bb';
    const response = await post(
      { priceId: 'price_123' },
      `${ACQUISITION_COOKIE_NAME}=${acquisitionId}`
    );
    expect(response.status).toBe(200);
    const [call] = mockCreateCheckoutSession.mock.calls.at(-1) ?? [];
    const segments = call.idempotencyKey.split(':');
    expect(segments).toEqual([
      'checkout',
      'user_123',
      'price_123',
      'default',
      expect.any(String),
      expect.any(String),
    ]);
    expect(segments[5]).toMatch(/^\d+$/);
    expect(mockCreateCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        correlation: expect.objectContaining({ acquisitionId }),
      })
    );
    expect(mockRecordArtistOfferStage).toHaveBeenCalledWith(
      acquisitionId,
      'checkout'
    );
  });

  it('returns service unavailable when Stripe retries are exhausted', async () => {
    const transient = Object.assign(new Error('connection reset'), {
      type: 'StripeConnectionError',
    });
    mockCreateCheckoutSession.mockRejectedValue(transient);

    const responsePromise = post({ priceId: 'price_123' });
    await vi.runAllTimersAsync();
    const response = await responsePromise;

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error:
        'Payment service is temporarily unavailable. Please try again in a moment.',
    });
    expect(response.headers.get('Retry-After')).toBe('5');
  });

  it('logs dogfood failures under E2E_TEST_MODE in the catch path', async () => {
    vi.stubEnv('E2E_TEST_MODE', '1');
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    mockCreateCheckoutSession.mockRejectedValue(new Error('boom'));

    const response = await post({ priceId: 'price_123' });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: 'Failed to create checkout session: boom',
    });
    expect(consoleError).toHaveBeenCalledWith(
      '[claim-dogfood] checkout session creation failed:',
      expect.any(Error)
    );
    expect(mockCaptureRevenueSpineFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        reportingOwner: 'checkout-route',
        stage: 'checkout',
        severity: 'blocked',
        userId: 'user_123',
      })
    );
    consoleError.mockRestore();
  });

  it('rejects invalid checkout correlation fields with 400', async () => {
    const response = await post({
      priceId: 'price_123',
      claimId: 12345,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'Invalid checkout correlation field: claimId',
    });
    expect(mockCreateCheckoutSession).not.toHaveBeenCalled();
  });

  it('logs the resolved plan before creating the Stripe session', async () => {
    expect((await post({ priceId: 'price_123' })).status).toBe(200);
    expect(loggerInfo).toHaveBeenCalledWith('Creating checkout session for:', {
      userId: 'user_123',
      priceId: 'price_123',
      plan: 'standard',
      description: 'Standard Monthly',
    });
  });
});
