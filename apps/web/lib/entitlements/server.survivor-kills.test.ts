/**
 * C(pay) mutation survivor kills for lib/entitlements/server.ts.
 * Colocated so mutation-diff --max-tests 4 ranks this suite first.
 * Production unchanged; ≤8 vi.mock; hermetic only.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENTITLEMENT_REGISTRY } from '@/lib/entitlements/registry';

const mockCachedAuth = vi.hoisted(() => vi.fn());
const mockCachedCurrentUser = vi.hoisted(() => vi.fn());
const mockGetUserBillingInfo = vi.hoisted(() => vi.fn());
const mockGetUserBillingInfoByAppId = vi.hoisted(() => vi.fn());
const mockIsAdmin = vi.hoisted(() => vi.fn());
const mockHasRecentAdminMfaReverification = vi.hoisted(() => vi.fn());
const mockCaptureRevenueSpineFailure = vi.hoisted(() => vi.fn());
const mockIsLegacyFanSendPrice = vi.hoisted(() => vi.fn());
const mockGetPriceMappingDetails = vi.hoisted(() => vi.fn());
const mockLoggerError = vi.hoisted(() => vi.fn());
const mockLoggerWarn = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: mockCachedAuth,
  getCachedCurrentUser: mockCachedCurrentUser,
}));

vi.mock('@/lib/stripe/customer-sync', () => ({
  getUserBillingInfo: mockGetUserBillingInfo,
  getUserBillingInfoByAppId: mockGetUserBillingInfoByAppId,
}));

vi.mock('@/lib/admin/roles', () => ({
  isAdmin: mockIsAdmin,
}));

vi.mock('@/lib/admin/mfa', () => ({
  hasRecentAdminMfaReverification: mockHasRecentAdminMfaReverification,
}));

vi.mock('@/lib/observability/revenue-spine', () => ({
  captureRevenueSpineFailure: mockCaptureRevenueSpineFailure,
}));

vi.mock('@/lib/stripe/config', () => ({
  isLegacyFanSendPrice: mockIsLegacyFanSendPrice,
  getPriceMappingDetails: mockGetPriceMappingDetails,
  PRICE_MAPPING_COLLISIONS: new Set(),
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: {
    error: mockLoggerError,
    warn: mockLoggerWarn,
    info: vi.fn(),
  },
}));

import {
  BillingUnavailableError,
  getAppUserEntitlements,
  getCurrentUserEntitlements,
} from './server';

const USER = '00000000-0000-4000-8000-00000000dead';

function authedSession(overrides?: { has?: () => boolean }) {
  mockCachedAuth.mockResolvedValue({
    userId: USER,
    ...overrides,
  });
  mockCachedCurrentUser.mockResolvedValue({
    primaryEmailAddress: { emailAddress: 'viewer@example.com' },
  });
  mockIsAdmin.mockResolvedValue(false);
  mockHasRecentAdminMfaReverification.mockResolvedValue(false);
}

function billingOk(data: Record<string, unknown>) {
  mockGetUserBillingInfo.mockResolvedValue({
    success: true,
    data: {
      userId: USER,
      email: 'billing@example.com',
      isAdmin: false,
      isPro: false,
      plan: 'free',
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      stripePriceId: null,
      trialEndsAt: null,
      ...data,
    },
  });
}

describe('entitlements server survivor kills', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-27T12:00:00.000Z'));
    mockIsLegacyFanSendPrice.mockReturnValue(false);
    mockGetPriceMappingDetails.mockReturnValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns canonical unauthenticated entitlements including registry free flags', async () => {
    mockCachedAuth.mockResolvedValue({ userId: null });
    mockCachedCurrentUser.mockResolvedValue(null);

    const result = await getCurrentUserEntitlements();

    expect(result).toMatchObject({
      userId: null,
      email: null,
      isAuthenticated: false,
      isAdmin: false,
      plan: 'free',
      isPro: false,
      hasAdvancedFeatures: false,
      isTrialing: false,
      trialEndsAt: null,
      trialDaysRemaining: null,
      ...ENTITLEMENT_REGISTRY.free.booleans,
      ...ENTITLEMENT_REGISTRY.free.limits,
    });
    expect(mockGetUserBillingInfo).not.toHaveBeenCalled();
  });

  it('formats BillingUnavailableError with explicit cause and unknown fallback', () => {
    expect(
      new BillingUnavailableError(USER, true, 'stripe-outage').message
    ).toBe(`Billing data unavailable for user ${USER}: stripe-outage`);
    expect(new BillingUnavailableError(USER, false).message).toBe(
      `Billing data unavailable for user ${USER}: unknown`
    );
    expect(new BillingUnavailableError(USER, false).name).toBe(
      'BillingUnavailableError'
    );
  });

  it('maps billing User not found to missing_user and record_missing spine', async () => {
    authedSession();
    mockGetUserBillingInfo.mockResolvedValue({
      success: false,
      error: 'User not found',
    });

    const result = await getCurrentUserEntitlements();

    expect(result.billingVerification).toBe('missing_user');
    expect(result.plan).toBe('free');
    expect(mockCaptureRevenueSpineFailure).toHaveBeenCalledWith({
      reportingOwner: 'entitlement-read',
      stage: 'entitlement_readback',
      failureCode: 'record_missing',
      severity: 'degraded',
      userId: USER,
    });
    expect(mockLoggerWarn).not.toHaveBeenCalledWith(
      'Billing lookup failed, degrading to free tier',
      expect.anything()
    );
  });

  it('degrades unavailable billing with warn payload and spine billing_unavailable', async () => {
    authedSession();
    mockGetUserBillingInfo.mockResolvedValue({
      success: false,
      error: 'connection reset',
    });

    const result = await getCurrentUserEntitlements();

    expect(result.billingVerification).toBe('unavailable');
    expect(mockCaptureRevenueSpineFailure).toHaveBeenCalledWith({
      reportingOwner: 'entitlement-read',
      stage: 'entitlement_readback',
      failureCode: 'billing_unavailable',
      severity: 'degraded',
      userId: USER,
    });
    expect(mockLoggerWarn).toHaveBeenCalledWith(
      'Billing lookup failed, degrading to free tier',
      { userId: USER, error: 'connection reset' }
    );
  });

  it('treats success without data as missing_user with record_missing spine', async () => {
    authedSession();
    mockGetUserBillingInfo.mockResolvedValue({ success: true, data: null });

    const result = await getCurrentUserEntitlements();

    expect(result.billingVerification).toBe('missing_user');
    expect(mockCaptureRevenueSpineFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        failureCode: 'record_missing',
        severity: 'unknown',
      })
    );
  });

  it('logs identity resolution failures without aborting entitlements read', async () => {
    authedSession();
    mockCachedCurrentUser.mockRejectedValue(new Error('identity down'));
    billingOk({ isPro: true, plan: 'pro', stripeCustomerId: 'cus_1' });

    const result = await getCurrentUserEntitlements();

    expect(mockLoggerError).toHaveBeenCalledWith(
      'Failed to load user identity for entitlements',
      expect.objectContaining({ error: expect.any(Error) })
    );
    expect(result.email).toBe('billing@example.com');
    expect(result.plan).toBe('pro');
  });

  it('requires recent admin MFA before granting isAdmin on session users', async () => {
    authedSession();
    mockIsAdmin.mockResolvedValue(true);
    mockHasRecentAdminMfaReverification.mockResolvedValue(false);
    billingOk({ isPro: false, plan: 'free' });

    expect((await getCurrentUserEntitlements()).isAdmin).toBe(false);

    mockHasRecentAdminMfaReverification.mockResolvedValue(true);
    expect((await getCurrentUserEntitlements()).isAdmin).toBe(true);
  });

  it('normalizes active trial windows with ISO trialEndsAt and day count', async () => {
    authedSession();
    billingOk({
      plan: 'trial',
      isPro: false,
      trialEndsAt: new Date('2026-11-29T12:00:00.000Z'),
    });

    const result = await getCurrentUserEntitlements();

    expect(result).toMatchObject({
      plan: 'trial',
      isTrialing: true,
      trialEndsAt: '2026-11-29T12:00:00.000Z',
      trialDaysRemaining: 2,
      billingVerification: 'verified',
    });
  });

  it('expires stale trial plan rows back to free', async () => {
    authedSession();
    billingOk({
      plan: 'trial',
      isPro: false,
      trialEndsAt: new Date('2026-11-20T12:00:00.000Z'),
    });

    const result = await getCurrentUserEntitlements();

    expect(result.plan).toBe('free');
    expect(result.isTrialing).toBe(false);
    expect(result.trialDaysRemaining).toBeNull();
  });

  it('preserves founding and growth paid plan identifiers', async () => {
    authedSession();
    billingOk({
      isPro: true,
      plan: 'founding',
      stripeCustomerId: 'cus_f',
      stripeSubscriptionId: 'sub_f',
    });
    expect((await getCurrentUserEntitlements()).plan).toBe('founding');

    billingOk({
      isPro: true,
      plan: 'growth',
      stripeCustomerId: 'cus_g',
      stripeSubscriptionId: 'sub_g',
    });
    expect((await getCurrentUserEntitlements()).plan).toBe('growth');
  });

  it('records plan mismatch telemetry when isPro conflicts with db plan', async () => {
    authedSession();
    billingOk({
      isPro: true,
      plan: 'weird-plan',
      stripeCustomerId: 'cus_x',
      stripeSubscriptionId: 'sub_x',
    });

    const result = await getCurrentUserEntitlements();

    expect(result.billingPlanMismatch).toEqual({
      rawPlan: 'weird-plan',
      normalizedPlan: 'pro',
      reason: 'is_pro_true_with_non_paid_plan',
    });
    expect(mockLoggerWarn).toHaveBeenCalledWith(
      'Billing plan mismatch normalized for entitlements',
      expect.objectContaining({
        userId: USER,
        rawPlan: 'weird-plan',
        normalizedPlan: 'pro',
        reason: 'is_pro_true_with_non_paid_plan',
        hasStripeCustomer: true,
        hasStripeSubscription: true,
      })
    );
    expect(mockCaptureRevenueSpineFailure).toHaveBeenCalledWith(
      expect.objectContaining({ failureCode: 'plan_mismatch' })
    );
  });

  it('prefers billing email over session email when both exist', async () => {
    authedSession();
    billingOk({
      email: 'db-primary@example.com',
      isPro: true,
      plan: 'pro',
      stripeCustomerId: 'cus_1',
      stripeSubscriptionId: 'sub_1',
    });

    expect((await getCurrentUserEntitlements()).email).toBe(
      'db-primary@example.com'
    );
  });

  it('gates fan notifications unless trialing or legacy price provenance', async () => {
    authedSession();
    billingOk({
      isPro: true,
      plan: 'pro',
      stripeCustomerId: 'cus_p',
      stripeSubscriptionId: 'sub_p',
      stripePriceId: 'price_new',
    });
    mockIsLegacyFanSendPrice.mockReturnValue(false);

    expect((await getCurrentUserEntitlements()).canSendNotifications).toBe(
      false
    );
    expect(mockLoggerWarn).toHaveBeenCalledWith(
      'Paid fan sending requires verified legacy price provenance',
      { userId: USER, hasStripePriceId: true }
    );

    mockLoggerWarn.mockClear();
    mockIsLegacyFanSendPrice.mockReturnValue(true);
    expect((await getCurrentUserEntitlements()).canSendNotifications).toBe(
      true
    );
    expect(mockLoggerWarn).not.toHaveBeenCalledWith(
      'Paid fan sending requires verified legacy price provenance',
      expect.anything()
    );
  });

  it('passes fresh session auth to cached readers when requested', async () => {
    authedSession();
    billingOk({ isPro: false, plan: 'free' });

    await getCurrentUserEntitlements({ session: 'fresh' });

    expect(mockCachedAuth).toHaveBeenCalledWith({ session: 'fresh' });
    expect(mockCachedCurrentUser).toHaveBeenCalledWith({ session: 'fresh' });
  });

  it('routes app-user reads through billing-by-app without ambient session', async () => {
    mockGetUserBillingInfoByAppId.mockResolvedValue({
      success: true,
      data: {
        userId: USER,
        email: 'api@example.com',
        isAdmin: false,
        isPro: true,
        plan: 'pro',
        stripeCustomerId: 'cus_api',
        stripeSubscriptionId: 'sub_api',
        stripePriceId: null,
        trialEndsAt: null,
      },
    });

    const result = await getAppUserEntitlements(USER);

    expect(result).toMatchObject({
      userId: USER,
      isAdmin: false,
      plan: 'pro',
      billingVerification: 'verified',
    });
    expect(mockGetUserBillingInfoByAppId).toHaveBeenCalledWith(USER);
    expect(mockCachedAuth).not.toHaveBeenCalled();
    expect(mockIsAdmin).not.toHaveBeenCalled();
  });
});
