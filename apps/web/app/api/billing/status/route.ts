/**
 * Billing Status API
 * Returns the current user's billing information
 */

import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getCachedAuth } from '@/lib/auth/cached';
import { getCachedDevTestAuthSession } from '@/lib/auth/dev-test-auth.server';
import { hasFailedCard } from '@/lib/billing/card-failed';
import type { BillingStatusCachePayload } from '@/lib/billing/status-cache';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { isVisualCaptureSyntheticAuthEnabled } from '@/lib/e2e/runtime';
import { canAutomaticallyCreateLinks } from '@/lib/entitlements/automatic-links';
import {
  readBillingStatusCacheGeneration,
  readCurrentCachedBillingStatus,
  writeGenerationTaggedBillingStatus,
} from '@/lib/entitlements/billing-status-cache-generation';
import { resolveStatusPlan } from '@/lib/entitlements/effective-plan';
import { captureError } from '@/lib/error-tracking';
import { RETRY_AFTER_SERVICE } from '@/lib/http/headers';
import { isLegacyFanSendPrice } from '@/lib/stripe/config';
import { getUserBillingInfo } from '@/lib/stripe/customer-sync';
import { logger } from '@/lib/utils/logger';

export const runtime = 'nodejs';

// Cache billing status briefly to reduce Stripe API calls while maintaining freshness
// private: Only browser can cache (not CDNs), max-age: 60s, stale-while-revalidate: 5 min
const CACHE_HEADERS = {
  'Cache-Control': 'private, max-age=60, stale-while-revalidate=300',
} as const;

// No caching for error responses
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

const BILLING_STATUS_CACHE_TTL_SECONDS = 60 * 60; // 1 hour

type BillingStatusPayload = BillingStatusCachePayload;

async function readTrialFields(appUserId: string): Promise<{
  trialStartedAt: string | null;
  trialNotificationsSent: number;
}> {
  try {
    const row = await db
      .select({
        trialStartedAt: users.trialStartedAt,
        trialNotificationsSent: users.trialNotificationsSent,
      })
      .from(users)
      .where(eq(users.id, appUserId))
      .limit(1);

    const record = row[0];
    if (!record) {
      return {
        trialStartedAt: null,
        trialNotificationsSent: 0,
      };
    }

    return {
      trialStartedAt: record.trialStartedAt?.toISOString() ?? null,
      trialNotificationsSent: record.trialNotificationsSent ?? 0,
    };
  } catch (error) {
    logger.warn('Trial field read failed; defaulting to nulls', {
      appUserId,
      error,
    });
    return {
      trialStartedAt: null,
      trialNotificationsSent: 0,
    };
  }
}

interface BillingStatusStalePayload extends BillingStatusPayload {
  _stale: true;
  _staleReason: string;
}

function buildBillingStatusPayload(params: {
  stripePriceId?: string | null;
  isPro: boolean;
  plan: string | null | undefined;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialNotificationsSent: number;
}): BillingStatusPayload {
  const paidCapabilities = {
    canAutoCreateLinks: canAutomaticallyCreateLinks(params),
    canSendNotifications:
      params.isPro && isLegacyFanSendPrice(params.stripePriceId),
  };
  return {
    ...resolveStatusPlan({ ...params, paidCapabilities }),
    paidCapabilities,
    stripeCustomerId: params.stripeCustomerId,
    stripeSubscriptionId: params.stripeSubscriptionId,
    trialStartedAt: params.trialStartedAt,
    trialEndsAt: params.trialEndsAt,
    trialNotificationsSent: params.trialNotificationsSent,
  };
}

function writeBillingStatusCache(
  userId: string,
  payload: BillingStatusPayload,
  generation: number | null
): void {
  writeGenerationTaggedBillingStatus(
    userId,
    payload,
    generation,
    BILLING_STATUS_CACHE_TTL_SECONDS
  );
}

function buildStaleBillingStatusPayload(
  payload: BillingStatusPayload
): BillingStatusStalePayload {
  return {
    ...payload,
    ...resolveStatusPlan(payload),
    _stale: true,
    _staleReason: 'Payment service temporarily unavailable',
  };
}

export async function GET() {
  try {
    // Check authentication
    // Billing state is an access-control read. A revoked database session must
    // not be resurrected by Better Auth's signed cookie cache.
    const { userId } = await getCachedAuth({ session: 'fresh' });
    if (!userId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    // Secretless visual capture has no database, so its synthetic actor has no
    // billing row. Answer as the no-row case below instead of an outage, only
    // for that exact bypass session.
    if (
      isVisualCaptureSyntheticAuthEnabled() &&
      (await getCachedDevTestAuthSession())?.dbUserId === userId
    ) {
      return NextResponse.json(
        buildBillingStatusPayload({
          isPro: false,
          plan: 'free',
          stripeCustomerId: null,
          stripeSubscriptionId: null,
          trialStartedAt: null,
          trialEndsAt: null,
          trialNotificationsSent: 0,
        }),
        { headers: NO_STORE_HEADERS }
      );
    }

    // Read the cache generation BEFORE the billing row: a webhook that
    // commits after this read bumps it, so the snapshot below can never be
    // served after that write (lib/entitlements/billing-status-cache-generation.ts).
    const cacheGeneration = await readBillingStatusCacheGeneration(userId);

    // Get user's billing information
    const billingResult = await getUserBillingInfo();
    if (!billingResult.success) {
      const cached = await readCurrentCachedBillingStatus(userId);
      if (cached) {
        return NextResponse.json(
          buildStaleBillingStatusPayload(cached.payload),
          { headers: CACHE_HEADERS }
        );
      }

      // Billing lookup failed — surface as 503 so clients can distinguish
      // "free user" from "billing system unavailable" and show a retry state
      // instead of silently revoking pro features.
      logger.warn('Billing lookup failed for user (transient):', {
        userId,
        error: billingResult.error,
      });
      // Note: Not reporting to Sentry here — transient billing failures are
      // already captured upstream in fetchUserBillingData. Reporting again here
      // creates duplicate noise (835+ events). The 503 response lets clients
      // retry gracefully.
      return NextResponse.json(
        { error: 'Billing service temporarily unavailable' },
        {
          status: 503,
          headers: { ...NO_STORE_HEADERS, 'Retry-After': RETRY_AFTER_SERVICE },
        }
      );
    }

    const trialFields = await readTrialFields(userId);

    if (!billingResult.data) {
      // User exists in auth but not in database — likely needs onboarding
      const payload = buildBillingStatusPayload({
        isPro: false,
        plan: 'free',
        stripeCustomerId: null,
        stripeSubscriptionId: null,
        trialEndsAt: null,
        ...trialFields,
      });
      writeBillingStatusCache(userId, payload, cacheGeneration);
      return NextResponse.json(payload, { headers: CACHE_HEADERS });
    }

    const { isPro, stripeCustomerId, stripeSubscriptionId, plan } =
      billingResult.data;

    const payload = buildBillingStatusPayload({
      isPro,
      plan,
      stripeCustomerId,
      stripeSubscriptionId,
      stripePriceId: billingResult.data.stripePriceId,
      // Resolve expiry from the same billing snapshot as plan and isPro.
      trialEndsAt: billingResult.data.trialEndsAt?.toISOString() ?? null,
      ...trialFields,
    });

    writeBillingStatusCache(userId, payload, cacheGeneration);
    // Never cache a decline across a payment retry.
    if (!isPro && stripeCustomerId && !stripeSubscriptionId) {
      return NextResponse.json(
        { ...payload, cardFailed: await hasFailedCard(stripeCustomerId) },
        { headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(payload, { headers: CACHE_HEADERS });
  } catch (error) {
    logger.error('Error getting billing status:', error);

    await captureError('Billing status endpoint error', error, {
      route: '/api/billing/status',
    });

    return NextResponse.json(
      { error: 'Failed to get billing status' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
