import 'server-only';

import { hasRecentAdminMfaReverification } from '@/lib/admin/mfa';
import { isAdmin as checkAdminRole } from '@/lib/admin/roles';
import { getCachedAuth, getCachedCurrentUser } from '@/lib/auth/cached';
import { resolveUserIdentity } from '@/lib/auth/user-identity';
import { canAutomaticallyCreateLinks } from '@/lib/entitlements/automatic-links';
import {
  ENTITLEMENT_REGISTRY,
  getEntitlements,
  hasAdvancedFeatures,
  isProPlan,
} from '@/lib/entitlements/registry';
import { captureError } from '@/lib/error-tracking';
import { captureRevenueSpineFailure } from '@/lib/observability/revenue-spine';
import { isLegacyFanSendPrice } from '@/lib/stripe/config';
import {
  getUserBillingInfo,
  getUserBillingInfoByAppId,
} from '@/lib/stripe/customer-sync';
import { logger } from '@/lib/utils/logger';
import type {
  BillingPlanMismatch,
  BillingVerificationState,
  UserEntitlements,
  UserPlan,
} from '@/types';

const UNAUTHENTICATED_ENTITLEMENTS: UserEntitlements = {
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
};

function buildFreeEntitlements(params: {
  userId: string | null;
  email: string | null;
  isAuthenticated: boolean;
  isAdmin: boolean;
  billingVerification?: BillingVerificationState;
}): UserEntitlements {
  return {
    ...UNAUTHENTICATED_ENTITLEMENTS,
    userId: params.userId,
    email: params.email,
    isAuthenticated: params.isAuthenticated,
    isAdmin: params.isAdmin,
    ...(params.billingVerification
      ? { billingVerification: params.billingVerification }
      : {}),
  };
}

/**
 * Error class retained for backwards compatibility.
 *
 * `getCurrentUserEntitlements` no longer throws this error -- it degrades
 * gracefully to free-tier entitlements when billing is unavailable.
 * Admin status is fetched independently (Redis-cached) and preserved.
 *
 * @deprecated No longer thrown in production. Will be removed in a future release.
 */
export class BillingUnavailableError extends Error {
  constructor(
    public readonly userId: string,
    public readonly isAdmin: boolean,
    cause?: string
  ) {
    super(`Billing data unavailable for user ${userId}: ${cause ?? 'unknown'}`);
    this.name = 'BillingUnavailableError';
  }
}

function isMissingBillingRecord(error?: string): boolean {
  return error === 'User not found';
}

function normalizeBillingPlan(params: {
  rawPlan: string | null | undefined;
  isPro: boolean;
  trialEndsAt: Date | null;
}): {
  plan: UserPlan;
  isTrialing: boolean;
  trialEndsAt: string | null;
  trialDaysRemaining: number | null;
  mismatch: BillingPlanMismatch | null;
} {
  const rawPlan =
    typeof params.rawPlan === 'string' && params.rawPlan.length > 0
      ? params.rawPlan
      : null;
  let isTrialing = false;
  let trialEndsAt: string | null = null;
  let trialDaysRemaining: number | null = null;

  if (rawPlan === 'trial' && params.trialEndsAt) {
    const now = new Date();
    const trialActive = params.trialEndsAt > now;
    if (trialActive) {
      isTrialing = true;
      trialEndsAt = params.trialEndsAt.toISOString();
      trialDaysRemaining = Math.max(
        0,
        Math.floor(
          (params.trialEndsAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
        )
      );
      return {
        plan: 'trial',
        isTrialing,
        trialEndsAt,
        trialDaysRemaining,
        mismatch: null,
      };
    }
  }

  if (!params.isPro) {
    return {
      plan: 'free',
      isTrialing: false,
      trialEndsAt: null,
      trialDaysRemaining: null,
      mismatch: null,
    };
  }

  if (
    rawPlan === 'founding' ||
    rawPlan === 'pro' ||
    rawPlan === 'max' ||
    rawPlan === 'growth'
  ) {
    return {
      plan: rawPlan,
      isTrialing: false,
      trialEndsAt: null,
      trialDaysRemaining: null,
      mismatch: null,
    };
  }

  return {
    plan: 'pro',
    isTrialing: false,
    trialEndsAt: null,
    trialDaysRemaining: null,
    mismatch: {
      rawPlan,
      normalizedPlan: 'pro',
      reason: 'is_pro_true_with_non_paid_plan',
    },
  };
}

const FRESH_ENTITLEMENT_AUTH = { session: 'fresh' } as const;

export async function getCurrentUserEntitlements(options?: {
  session?: 'cookie' | 'fresh';
}): Promise<UserEntitlements> {
  const authResult =
    options?.session === 'fresh'
      ? await getCachedAuth(FRESH_ENTITLEMENT_AUTH)
      : await getCachedAuth();
  const { userId } = authResult;
  if (!userId) {
    return UNAUTHENTICATED_ENTITLEMENTS;
  }

  let userEmail: string | null = null;
  try {
    const userIdentity = resolveUserIdentity(
      await (options?.session === 'fresh'
        ? getCachedCurrentUser(FRESH_ENTITLEMENT_AUTH)
        : getCachedCurrentUser())
    );
    userEmail = userIdentity.email;
  } catch (error) {
    void captureError(
      'Failed to load user identity for entitlements',
      undefined,
      { operation: 'entitlements/server' }
    );

    logger.error('Failed to load user identity for entitlements', {
      error,
    });
  }

  // Check admin status independently of billing. Postgres is the source of
  // truth; `isAdmin` does not read Redis. This avoids losing admin status
  // when the billing query fails due to transient DB/connection issues.
  const [hasAdminRole, billing] = await Promise.all([
    checkAdminRole(userId),
    getUserBillingInfo(),
  ]);
  const adminStatus =
    hasAdminRole && (await hasRecentAdminMfaReverification(authResult));

  return resolveBillingEntitlements(userId, userEmail, adminStatus, billing);
}

/** API keys prove an app user, never a recent administrator MFA session. */
export async function getAppUserEntitlements(
  appUserId: string
): Promise<UserEntitlements> {
  return resolveBillingEntitlements(
    appUserId,
    null,
    false,
    await getUserBillingInfoByAppId(appUserId)
  );
}

function resolveBillingEntitlements(
  userId: string,
  userEmail: string | null,
  adminStatus: boolean,
  billing: Awaited<ReturnType<typeof getUserBillingInfo>>
): UserEntitlements {
  if (!billing.success) {
    captureRevenueSpineFailure({
      stage: 'entitlement_readback',
      failureCode: isMissingBillingRecord(billing.error)
        ? 'record_missing'
        : 'billing_unavailable',
      severity: 'degraded',
      userId,
    });
    if (isMissingBillingRecord(billing.error)) {
      return buildFreeEntitlements({
        userId,
        email: userEmail,
        isAuthenticated: true,
        isAdmin: adminStatus,
        billingVerification: 'missing_user',
      });
    }

    // Billing lookup failed (transient DB/connection error).
    // Degrade gracefully to free-tier entitlements instead of throwing.
    // This prevents unhandled BillingUnavailableError from crashing API
    // routes and dashboard pages. Pro users temporarily lose features
    // during the outage, but the app remains functional. The underlying
    // DB failure is already captured upstream in fetchUserBillingData.
    logger.warn('Billing lookup failed, degrading to free tier', {
      userId,
      error: billing.error,
    });
    return buildFreeEntitlements({
      userId,
      email: userEmail,
      isAuthenticated: true,
      isAdmin: adminStatus,
      billingVerification: 'unavailable',
    });
  }

  if (!billing.data) {
    captureRevenueSpineFailure({
      stage: 'entitlement_readback',
      failureCode: 'record_missing',
      severity: 'unknown',
      userId,
    });
    // User exists in auth but not in billing DB — genuinely a new/free user.
    return buildFreeEntitlements({
      userId,
      email: userEmail,
      isAuthenticated: true,
      isAdmin: adminStatus,
      billingVerification: 'missing_user',
    });
  }

  const {
    email: emailFromDb,
    isPro,
    plan: dbPlan,
    stripePriceId,
    trialEndsAt: rawTrialEndsAt,
  } = billing.data;
  const effectiveEmail = emailFromDb || userEmail;

  const normalized = normalizeBillingPlan({
    rawPlan: dbPlan,
    isPro,
    trialEndsAt: rawTrialEndsAt,
  });

  if (normalized.mismatch) {
    captureRevenueSpineFailure({
      stage: 'entitlement_readback',
      failureCode: 'plan_mismatch',
      severity: 'degraded',
      userId,
    });
    logger.warn('Billing plan mismatch normalized for entitlements', {
      userId,
      rawPlan: normalized.mismatch.rawPlan,
      normalizedPlan: normalized.mismatch.normalizedPlan,
      reason: normalized.mismatch.reason,
      hasStripeCustomer: Boolean(billing.data.stripeCustomerId),
      hasStripeSubscription: Boolean(billing.data.stripeSubscriptionId),
    });
  }

  const ent = getEntitlements(normalized.plan);
  const canSendNotifications =
    ent.booleans.canSendNotifications &&
    (normalized.isTrialing || isLegacyFanSendPrice(stripePriceId));
  if (ent.booleans.canSendNotifications && !canSendNotifications) {
    logger.warn('Paid fan sending requires verified legacy price provenance', {
      userId,
      hasStripePriceId: Boolean(stripePriceId),
    });
  }

  return {
    userId,
    email: effectiveEmail,
    isAuthenticated: true,
    isAdmin: adminStatus,
    plan: normalized.plan,
    isPro: isProPlan(normalized.plan),
    hasAdvancedFeatures: hasAdvancedFeatures(normalized.plan),
    isTrialing: normalized.isTrialing,
    trialEndsAt: normalized.trialEndsAt,
    trialDaysRemaining: normalized.trialDaysRemaining,
    billingVerification: 'verified',
    ...(normalized.mismatch
      ? { billingPlanMismatch: normalized.mismatch }
      : {}),
    hasStripeCustomer: Boolean(billing.data.stripeCustomerId),
    hasStripeSubscription: Boolean(billing.data.stripeSubscriptionId),
    ...ent.booleans,
    ...ent.limits,
    canAutoCreateLinks: canAutomaticallyCreateLinks(billing.data),
    canSendNotifications,
  };
}
