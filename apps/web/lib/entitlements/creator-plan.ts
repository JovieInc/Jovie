import 'server-only';

import { aliasedTable, eq, inArray } from 'drizzle-orm';
import { db, withRetry } from '@/lib/db';
import { QUERY_TIMEOUTS } from '@/lib/db/query-timeout';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles, userProfileClaims } from '@/lib/db/schema/profiles';
import { captureError } from '@/lib/error-tracking';
import { isLegacyFanSendPrice } from '@/lib/stripe/config';
import { logger } from '@/lib/utils/logger';
import {
  type AutomaticLinkBilling,
  canAutomaticallyCreateLinks,
} from './automatic-links';
import {
  getEntitlements,
  type PlanEntitlements,
  type PlanId,
  resolveCanonicalPlanId,
} from './registry';

const claimedUsers = aliasedTable(users, 'claimed_users');
const legacyUsers = aliasedTable(users, 'legacy_users');

/**
 * The plan a creator is entitled to right now, for surfaces without a session
 * (public pages, crons). Mirrors normalizeBillingPlan in ./server.ts:
 * - users.plan stays 'trial' after the window closes, so trial expiry is
 *   enforced at read time;
 * - a stored paid plan without an active subscription (`isPro` false, e.g.
 *   cancelled) is Free, so cancelled creators lose paid public features;
 * - legacy names map to canonical plans (founding -> pro, growth -> max).
 */
export function resolveEffectivePlan(
  rawPlan: string | null | undefined,
  trialEndsAt: Date | null | undefined,
  isPro: boolean | null | undefined
): PlanId {
  const plan = resolveCanonicalPlanId(rawPlan) ?? 'free';
  if (plan === 'trial') {
    return trialEndsAt && trialEndsAt > new Date() ? 'trial' : 'free';
  }
  if (plan !== 'free' && isPro !== true) return 'free';
  return plan;
}

/**
 * Resolve outbound capability without changing existing legacy paid contracts.
 *
 * The public Artist Visibility offer does not include fan-send spend. Existing
 * subscribers retain the capability only when their persisted Stripe price is
 * an explicitly mapped legacy price; missing, active-offer, and unknown prices
 * fail closed.
 */
export function getCreatorPlanEntitlements(
  plan: PlanId,
  stripePriceId?: string | null,
  billing?: Pick<AutomaticLinkBilling, 'isPro' | 'stripeSubscriptionId'>
): PlanEntitlements {
  const base = getEntitlements(plan);
  const entitlements: PlanEntitlements = {
    ...base,
    booleans: {
      ...base.booleans,
      canAutoCreateLinks: canAutomaticallyCreateLinks({
        ...billing,
        plan,
        stripePriceId,
      }),
    },
  };
  if (
    plan === 'trial' ||
    !entitlements.booleans.canSendNotifications ||
    isLegacyFanSendPrice(stripePriceId)
  ) {
    return entitlements;
  }

  logger.warn(
    '[entitlements] Paid fan sending requires a verified legacy price',
    { plan, hasStripePriceId: Boolean(stripePriceId) }
  );
  return {
    ...entitlements,
    booleans: { ...entitlements.booleans, canSendNotifications: false },
  };
}

/**
 * Look up a creator's plan and entitlements by their profile ID.
 *
 * Used by server-side code that operates outside an authenticated session
 * (e.g. public smartlink pages, notification crons) where we have a
 * creatorProfileId but no session user.
 */
export async function getCreatorEntitlements(
  creatorProfileId: string
): Promise<{ plan: PlanId; entitlements: PlanEntitlements }> {
  const { plan, entitlements } =
    await getCreatorEntitlementsWithOwner(creatorProfileId);
  return { plan, entitlements };
}

/** Bind billing evidence to its owner in the same database read. */
export async function getCreatorEntitlementsWithOwner(
  creatorProfileId: string
): Promise<{
  plan: PlanId;
  entitlements: PlanEntitlements;
  ownerUserId: string | null;
}> {
  try {
    const [result] = await withRetry(
      () =>
        db
          .select({
            claimedUserId: userProfileClaims.userId,
            claimedPlan: claimedUsers.plan,
            claimedIsPro: claimedUsers.isPro,
            claimedStripeSubscriptionId: claimedUsers.stripeSubscriptionId,
            claimedTrialEndsAt: claimedUsers.trialEndsAt,
            claimedStripePriceId: claimedUsers.stripePriceId,
            legacyUserId: creatorProfiles.userId,
            legacyPlan: legacyUsers.plan,
            legacyIsPro: legacyUsers.isPro,
            legacyStripeSubscriptionId: legacyUsers.stripeSubscriptionId,
            legacyTrialEndsAt: legacyUsers.trialEndsAt,
            legacyStripePriceId: legacyUsers.stripePriceId,
          })
          .from(creatorProfiles)
          .leftJoin(
            userProfileClaims,
            eq(userProfileClaims.creatorProfileId, creatorProfiles.id)
          )
          .leftJoin(claimedUsers, eq(claimedUsers.id, userProfileClaims.userId))
          .leftJoin(legacyUsers, eq(legacyUsers.id, creatorProfiles.userId))
          .where(eq(creatorProfiles.id, creatorProfileId))
          .orderBy(userProfileClaims.userId)
          .limit(1),
      `creatorEntitlements(${creatorProfileId})`,
      { operation: 'read', retryBudgetMs: QUERY_TIMEOUTS.api }
    );

    const ownerUserId = result?.claimedUserId ?? result?.legacyUserId ?? null;
    if (!ownerUserId) {
      return {
        plan: 'free',
        entitlements: getEntitlements('free'),
        ownerUserId: null,
      };
    }

    const plan = resolveEffectivePlan(
      result?.claimedUserId ? result.claimedPlan : result?.legacyPlan,
      result?.claimedUserId
        ? result.claimedTrialEndsAt
        : result?.legacyTrialEndsAt,
      result?.claimedUserId ? result.claimedIsPro : result?.legacyIsPro
    );

    const stripePriceId = result?.claimedUserId
      ? result.claimedStripePriceId
      : result?.legacyStripePriceId;
    return {
      plan,
      ownerUserId,
      entitlements: getCreatorPlanEntitlements(plan, stripePriceId, {
        isPro: result?.claimedUserId
          ? result.claimedIsPro
          : result?.legacyIsPro,
        stripeSubscriptionId: result?.claimedUserId
          ? result.claimedStripeSubscriptionId
          : result?.legacyStripeSubscriptionId,
      }),
    };
  } catch (error) {
    void captureError('Failed to load creator entitlements', undefined, {
      operation: 'entitlements/creator-plan',
    });

    logger.error(
      'Failed to load creator entitlements',
      {
        creatorProfileId,
        error,
        helper: 'getCreatorEntitlements',
      },
      'public-smart-link'
    );
    return {
      plan: 'free',
      entitlements: getEntitlements('free'),
      ownerUserId: null,
    };
  }
}

/**
 * Look up plans and entitlements for multiple creators in a single query.
 *
 * Used by cron jobs that need to check entitlements for a batch of creators
 * without issuing N individual queries.
 */
export async function getBatchCreatorEntitlements(
  creatorProfileIds: string[]
): Promise<Map<string, { plan: PlanId; entitlements: PlanEntitlements }>> {
  if (creatorProfileIds.length === 0) return new Map();

  const ownershipRows = await db
    .select({
      creatorProfileId: creatorProfiles.id,
      claimedUserId: userProfileClaims.userId,
      legacyUserId: creatorProfiles.userId,
    })
    .from(creatorProfiles)
    .leftJoin(
      userProfileClaims,
      eq(userProfileClaims.creatorProfileId, creatorProfiles.id)
    )
    .orderBy(creatorProfiles.id, userProfileClaims.userId)
    .where(inArray(creatorProfiles.id, creatorProfileIds));

  const ownerByCreatorProfileId = new Map<
    string,
    { claimedUserId: string | null; legacyUserId: string | null }
  >();
  for (const row of ownershipRows) {
    const existing = ownerByCreatorProfileId.get(row.creatorProfileId);
    if (!existing) {
      ownerByCreatorProfileId.set(row.creatorProfileId, {
        claimedUserId: row.claimedUserId,
        legacyUserId: row.legacyUserId,
      });
      continue;
    }

    // Duplicate claim rows are invalid, but can appear transiently during
    // backfills. Keep the first deterministically ordered claimed owner so
    // public entitlement checks do not flap between plans.
    if (!existing.claimedUserId && row.claimedUserId) {
      ownerByCreatorProfileId.set(row.creatorProfileId, {
        claimedUserId: row.claimedUserId,
        legacyUserId: row.legacyUserId,
      });
    }
  }

  const ownerIds = Array.from(
    new Set(
      Array.from(ownerByCreatorProfileId.values())
        .map(row => row.claimedUserId ?? row.legacyUserId)
        .filter((userId): userId is string => Boolean(userId))
    )
  );

  const userPlans =
    ownerIds.length === 0
      ? []
      : await db
          .select({
            id: users.id,
            plan: users.plan,
            isPro: users.isPro,
            stripeSubscriptionId: users.stripeSubscriptionId,
            trialEndsAt: users.trialEndsAt,
            stripePriceId: users.stripePriceId,
          })
          .from(users)
          .where(inArray(users.id, ownerIds));

  const planByUserId = new Map(
    userPlans.map(row => [
      row.id,
      resolveEffectivePlan(row.plan, row.trialEndsAt, row.isPro),
    ])
  );
  const billingByUserId = new Map(userPlans.map(row => [row.id, row]));

  const map = new Map<
    string,
    { plan: PlanId; entitlements: PlanEntitlements }
  >();
  for (const [creatorProfileId, row] of ownerByCreatorProfileId) {
    const ownerUserId = row.claimedUserId ?? row.legacyUserId;
    const plan = ownerUserId
      ? (planByUserId.get(ownerUserId) ?? 'free')
      : 'free';
    map.set(creatorProfileId, {
      plan,
      entitlements: getCreatorPlanEntitlements(
        plan,
        ownerUserId ? billingByUserId.get(ownerUserId)?.stripePriceId : null,
        ownerUserId ? billingByUserId.get(ownerUserId) : undefined
      ),
    });
  }

  // Creators not found in the join default to 'free'
  for (const id of creatorProfileIds) {
    if (!map.has(id)) {
      map.set(id, { plan: 'free', entitlements: getEntitlements('free') });
    }
  }

  return map;
}

/**
 * Check whether a creator can send notifications based on their plan.
 * Convenience wrapper for the common notification-gating use case.
 */
export async function canCreatorSendNotifications(
  creatorProfileId: string
): Promise<boolean> {
  const { entitlements } = await getCreatorEntitlements(creatorProfileId);
  return entitlements.booleans.canSendNotifications;
}

/** Resolve the same deterministic claimed owner used by creator entitlements. */
export async function getCreatorOwnerUserId(
  creatorProfileId: string
): Promise<string | null> {
  const [row] = await db
    .select({
      claimedUserId: userProfileClaims.userId,
      legacyUserId: creatorProfiles.userId,
    })
    .from(creatorProfiles)
    .leftJoin(
      userProfileClaims,
      eq(userProfileClaims.creatorProfileId, creatorProfiles.id)
    )
    .where(eq(creatorProfiles.id, creatorProfileId))
    .orderBy(userProfileClaims.userId)
    .limit(1);
  return row?.claimedUserId ?? row?.legacyUserId ?? null;
}
