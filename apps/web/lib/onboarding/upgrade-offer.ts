import 'server-only';

import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { serverAnalyticsEvents } from '@/lib/db/schema/analytics';
import { getCurrentUserEntitlements } from '@/lib/entitlements/server';
import {
  type ServerAnalyticsDelivery,
  trackServerEvent,
} from '@/lib/server-analytics';

/**
 * Server-side state for the Jovie Pro ($199/mo) upgrade offer shown once
 * per claimed artist after their first profile claim during onboarding
 * (JOV-6675). Receipts persist in the append-only server funnel ledger
 * (JOV-6459) keyed by creator_profile, so the seen/accepted/dismissed state
 * survives sessions, devices, and re-renders — the offer can never nag twice.
 */
export const ONBOARDING_UPGRADE_OFFER_EVENTS = {
  seen: 'onboarding_upgrade_offer_seen',
  accepted: 'onboarding_upgrade_offer_accepted',
  dismissed: 'onboarding_upgrade_offer_dismissed',
} as const;

export type OnboardingUpgradeOfferKind =
  keyof typeof ONBOARDING_UPGRADE_OFFER_EVENTS;

/**
 * True when the signed-in buyer already pays for the plan, so the offer says
 * so instead of selling it again. A failed lookup counts as not paying.
 * The reverse trial every new claim starts carries Pro entitlements but is
 * not a purchase: trialing artists are exactly who the offer is for.
 */
export async function getUpgradePlanState() {
  const entitlements = await getCurrentUserEntitlements().catch(() => null);
  return {
    alreadyOnPlan:
      entitlements?.isPro === true && entitlements.isTrialing !== true,
    trialDaysRemaining: entitlements?.isTrialing
      ? entitlements.trialDaysRemaining
      : null,
  };
}

/**
 * Only Not Now dismisses the offer. Starting checkout can still end in
 * cancellation, a failed request, or a return via browser Back.
 */
export async function hasOnboardingUpgradeOfferState(
  profileId: string
): Promise<boolean> {
  const rows = await db
    .select({ id: serverAnalyticsEvents.id })
    .from(serverAnalyticsEvents)
    .where(
      and(
        eq(serverAnalyticsEvents.sourceEntityType, 'creator_profile'),
        eq(serverAnalyticsEvents.sourceEntityId, profileId),
        eq(
          serverAnalyticsEvents.eventName,
          ONBOARDING_UPGRADE_OFFER_EVENTS.dismissed
        )
      )
    )
    .limit(1);

  return rows.length > 0;
}

export async function recordOnboardingUpgradeOfferEvent(
  profileId: string,
  kind: OnboardingUpgradeOfferKind,
  plan: string
): Promise<ServerAnalyticsDelivery> {
  const event = ONBOARDING_UPGRADE_OFFER_EVENTS[kind];
  return trackServerEvent(
    event,
    { profileId, plan },
    undefined,
    kind === 'seen' ? { eventIdentity: `${event}:${profileId}` } : undefined
  );
}

/**
 * Durable checkout_shown for company-state (billing-funnel/v1). Day-scoped
 * per profile so refreshes do not inflate the rolling-7d count.
 */
export async function recordOnboardingCheckoutShown(input: {
  readonly profileId: string;
  readonly plan: string;
  readonly source: 'upsell_intercept' | 'paid_intent';
  readonly dayKey?: string;
}): Promise<ServerAnalyticsDelivery> {
  const dayKey = input.dayKey ?? new Date().toISOString().slice(0, 10);
  return trackServerEvent(
    'onboarding_checkout_shown',
    {
      profileId: input.profileId,
      plan: input.plan,
      source: input.source,
    },
    undefined,
    {
      eventIdentity: `onboarding_checkout_shown:${input.profileId}:${dayKey}`,
    }
  );
}
