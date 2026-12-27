/**
 * Stripe Connect Status - GET
 *
 * Returns the artist's Stripe Connect status including connection state,
 * onboarding completion, and payouts enablement.
 */

import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth/require-auth';
import { db } from '@/lib/db';
import { getUserByClerkId } from '@/lib/db/queries/shared';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { captureError } from '@/lib/error-tracking';
import { getAppFlagValue } from '@/lib/flags/server';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { isStripeConnectPlatformProfileBlocked } from '@/lib/stripe/connect-errors';
import {
  getStripeConnectReadiness,
  type StripeConnectReadiness,
} from '@/lib/stripe/connect-readiness';

export const runtime = 'nodejs';

/** Bounds a slow Stripe to about 16 s, so the page can say it is checking. */
const LIVE_STATUS_REQUEST = { timeout: 8000, maxNetworkRetries: 1 };

function getAttention(readiness: StripeConnectReadiness | null) {
  if (!readiness) return {};
  if (readiness.source === 'cache-stale-stripe-failed') {
    return { attention: 'unconfirmed' as const };
  }
  const ready = readiness.chargesEnabled && readiness.payoutsEnabled;
  if (readiness.onboardingComplete && !ready && readiness.needsInformation) {
    return { attention: 'needs_information' as const };
  }
  return {};
}

export async function GET() {
  const { userId: clerkUserId, error } = await requireAuth();
  if (error) return error;

  // Check feature flag
  if (
    !(await getAppFlagValue('STRIPE_CONNECT_ENABLED', { userId: clerkUserId }))
  ) {
    return NextResponse.json(
      { error: 'Stripe Connect is not enabled' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const user = await getUserByClerkId(db, clerkUserId);
    if (!user) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const [profile] = await db
      .select({
        id: creatorProfiles.id,
        stripeAccountId: creatorProfiles.stripeAccountId,
        stripeOnboardingComplete: creatorProfiles.stripeOnboardingComplete,
        stripeChargesEnabled: creatorProfiles.stripeChargesEnabled,
        stripePayoutsEnabled: creatorProfiles.stripePayoutsEnabled,
      })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.userId, user.id))
      .limit(1);

    if (!profile) {
      return NextResponse.json(
        { error: 'Creator profile not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const onboardingAvailable = !isStripeConnectPlatformProfileBlocked();

    // If no Stripe account, return disconnected status
    if (!profile.stripeAccountId) {
      return NextResponse.json(
        {
          connected: false,
          onboardingComplete: false,
          payoutsEnabled: false,
          email: null,
          onboardingAvailable,
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    // An account saved as ready is read from the cache until it expires. Any
    // other account is read live: it can change at any moment, and an artist
    // returning from Stripe must see where it stands now. Both reads share one
    // time limit. If Stripe fails, the helper captures a warning and the page
    // says the status is unconfirmed instead of showing the saved one.
    const savedAsReady =
      profile.stripeOnboardingComplete &&
      profile.stripePayoutsEnabled &&
      profile.stripeChargesEnabled !== false;
    const readiness = await getStripeConnectReadiness(profile.stripeAccountId, {
      forceRefresh: !savedAsReady,
      request: LIVE_STATUS_REQUEST,
    });

    return NextResponse.json(
      {
        connected: true,
        onboardingComplete:
          readiness?.onboardingComplete ?? profile.stripeOnboardingComplete,
        payoutsEnabled: readiness
          ? readiness.payoutsEnabled && readiness.chargesEnabled
          : profile.stripePayoutsEnabled,
        email: readiness?.payoutEmail ?? null,
        onboardingAvailable,
        ...getAttention(readiness),
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    captureError('Stripe Connect status check failed', err, {
      clerkUserId,
    });
    return NextResponse.json(
      { error: 'Failed to check Stripe Connect status' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
