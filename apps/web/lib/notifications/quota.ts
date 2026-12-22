/**
 * Email Quota Service
 *
 * Manages per-creator email sending quotas to prevent spam and ensure
 * fair usage across the platform. Implements the Laylo pattern of
 * tier-based rate limiting.
 *
 * Limits follow the creator's effective plan (quotaTierForPlan):
 * - Free and trial: 100 daily / 1,000 monthly
 * - Pro: 5,000 daily / 50,000 monthly
 * - Max: 25,000 daily / 250,000 monthly (enterprise tier)
 */

import { and, sql as drizzleSql, eq, gt, gte, lt } from 'drizzle-orm';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import {
  type CreatorEmailQuota,
  creatorEmailQuotas,
  releaseEmailMonthlyUsage,
} from '@/lib/db/schema/sender';
import {
  getCreatorEntitlements,
  getCreatorOwnerUserId,
} from '@/lib/entitlements/creator-plan';
import {
  type PlanId,
  TRIAL_NOTIFICATION_RECIPIENT_LIMIT,
} from '@/lib/entitlements/registry';
import {
  dailyResetSet,
  emailQuotaReservation,
  getStartOfNextDay,
  getStartOfNextMonth,
  monthlyResetSet,
} from './email-quota-counters';

export { releaseEmailQuota } from './email-quota-counters';

/** Quota limits by plan tier */
export const QUOTA_LIMITS = {
  free: { daily: 100, monthly: 1_000 },
  pro: { daily: 5_000, monthly: 50_000 },
  enterprise: { daily: 25_000, monthly: 250_000 },
} as const;

export type QuotaPlanTier = keyof typeof QUOTA_LIMITS;

/** Sending tier for each effective plan; trial keeps its lifetime allowance. */
const QUOTA_TIER_BY_PLAN: Readonly<Record<PlanId, QuotaPlanTier>> = {
  free: 'free',
  trial: 'free',
  pro: 'pro',
  max: 'enterprise',
};

export function quotaTierForPlan(plan: PlanId): QuotaPlanTier {
  return QUOTA_TIER_BY_PLAN[plan];
}

async function resolveQuotaTier(
  creatorProfileId: string
): Promise<QuotaPlanTier> {
  const { plan } = await getCreatorEntitlements(creatorProfileId);
  return quotaTierForPlan(plan);
}

export interface QuotaCheckResult {
  allowed: boolean;
  reason?: 'daily_limit' | 'monthly_limit';
  remaining: {
    daily: number;
    monthly: number;
  };
  limits: {
    daily: number;
    monthly: number;
  };
}

/**
 * Get or create quota record for a creator
 */
export async function getOrCreateQuota(
  creatorProfileId: string,
  planTier?: QuotaPlanTier
): Promise<CreatorEmailQuota> {
  const now = new Date();
  const tier = planTier ?? (await resolveQuotaTier(creatorProfileId));
  const limits = QUOTA_LIMITS[tier];

  // Try to get existing quota
  const [existing] = await db
    .select()
    .from(creatorEmailQuotas)
    .where(eq(creatorEmailQuotas.creatorProfileId, creatorProfileId))
    .limit(1);

  if (existing) {
    // Reset counters if periods have elapsed
    const needsDailyReset = existing.dailyResetAt < now;
    const needsMonthlyReset = existing.monthlyResetAt < now;
    // Plan changes move the stored limits; admin overrides stay put.
    const needsTierSync =
      !existing.hasCustomLimits &&
      (existing.dailyLimit !== limits.daily ||
        existing.monthlyLimit !== limits.monthly);

    if (needsDailyReset || needsMonthlyReset || needsTierSync) {
      // Counters are reset in SQL against the row's own reset time and never
      // written back from this read: a stale copy would erase reservations
      // made since, letting sends past the cap.
      const [updated] = await db
        .update(creatorEmailQuotas)
        .set({
          ...(needsTierSync && {
            dailyLimit: limits.daily,
            monthlyLimit: limits.monthly,
            metadata: { ...existing.metadata, planTier: tier },
          }),
          ...(needsDailyReset && dailyResetSet(now)),
          ...(needsMonthlyReset && monthlyResetSet(now)),
          updatedAt: now,
        })
        .where(eq(creatorEmailQuotas.id, existing.id))
        .returning();

      return updated;
    }

    return existing;
  }

  // Create new quota record; a concurrent first send may have created it.
  const [created] = await db
    .insert(creatorEmailQuotas)
    .values({
      creatorProfileId,
      dailyLimit: limits.daily,
      monthlyLimit: limits.monthly,
      dailySent: 0,
      monthlySent: 0,
      dailyResetAt: getStartOfNextDay(now),
      monthlyResetAt: getStartOfNextMonth(now),
      metadata: { planTier: tier },
    })
    .onConflictDoNothing({ target: creatorEmailQuotas.creatorProfileId })
    .returning();
  if (created) return created;

  const [raced] = await db
    .select()
    .from(creatorEmailQuotas)
    .where(eq(creatorEmailQuotas.creatorProfileId, creatorProfileId))
    .limit(1);
  return raced;
}

/**
 * Check if a creator can send more emails
 */
export async function checkQuota(
  creatorProfileId: string
): Promise<QuotaCheckResult> {
  const quota = await getOrCreateQuota(creatorProfileId);

  const dailyRemaining = Math.max(0, quota.dailyLimit - quota.dailySent);
  const monthlyRemaining = Math.max(0, quota.monthlyLimit - quota.monthlySent);

  if (dailyRemaining === 0) {
    return {
      allowed: false,
      reason: 'daily_limit',
      remaining: { daily: dailyRemaining, monthly: monthlyRemaining },
      limits: { daily: quota.dailyLimit, monthly: quota.monthlyLimit },
    };
  }

  if (monthlyRemaining === 0) {
    return {
      allowed: false,
      reason: 'monthly_limit',
      remaining: { daily: dailyRemaining, monthly: monthlyRemaining },
      limits: { daily: quota.dailyLimit, monthly: quota.monthlyLimit },
    };
  }

  return {
    allowed: true,
    remaining: { daily: dailyRemaining, monthly: monthlyRemaining },
    limits: { daily: quota.dailyLimit, monthly: quota.monthlyLimit },
  };
}

/**
 * Reserve one email against the creator's daily and monthly quota before the
 * provider is contacted.
 *
 * One conditional UPDATE is the reservation: the counters only move while
 * both are below their limits (or their period has ended), so concurrent
 * senders cannot pass the cap. checkQuota is a read and must never gate a send
 * on its own: check-then-increment lets concurrent sends through. Like the
 * trial and release-email reservations, a reservation is kept when the
 * provider outcome is a failure or unknown; releaseEmailQuota returns it only
 * when nothing was sent.
 */
export async function reserveEmailQuota(
  creatorProfileId: string,
  now: Date = new Date()
): Promise<QuotaCheckResult> {
  // Creates the row, syncs plan limits and applies due resets.
  const quota = await getOrCreateQuota(creatorProfileId);
  const q = creatorEmailQuotas;
  const reservation = emailQuotaReservation(now);

  const [reserved] = await db
    .update(q)
    .set(reservation.set)
    .where(
      and(eq(q.creatorProfileId, creatorProfileId), reservation.belowLimits)
    )
    .returning();

  if (reserved) {
    return {
      allowed: true,
      remaining: {
        daily: Math.max(0, reserved.dailyLimit - reserved.dailySent),
        monthly: Math.max(0, reserved.monthlyLimit - reserved.monthlySent),
      },
      limits: { daily: reserved.dailyLimit, monthly: reserved.monthlyLimit },
    };
  }

  const [current] = await db
    .select()
    .from(q)
    .where(eq(q.creatorProfileId, creatorProfileId))
    .limit(1);
  const row = current ?? quota;
  const daily = Math.max(0, row.dailyLimit - row.dailySent);
  const monthly = Math.max(0, row.monthlyLimit - row.monthlySent);
  return {
    allowed: false,
    reason: daily === 0 ? 'daily_limit' : 'monthly_limit',
    remaining: { daily, monthly },
    limits: { daily: row.dailyLimit, monthly: row.monthlyLimit },
  };
}

/**
 * Update quota limits for a creator (admin function)
 */
export async function updateQuotaLimits(
  creatorProfileId: string,
  limits: { daily?: number; monthly?: number },
  overrideReason?: string,
  overrideBy?: string
): Promise<CreatorEmailQuota | null> {
  const now = new Date();

  const [updated] = await db
    .update(creatorEmailQuotas)
    .set({
      ...(limits.daily !== undefined && { dailyLimit: limits.daily }),
      ...(limits.monthly !== undefined && { monthlyLimit: limits.monthly }),
      hasCustomLimits: true,
      metadata: drizzleSql`${creatorEmailQuotas.metadata} || ${JSON.stringify({
        overrideReason,
        overrideBy,
      })}::jsonb`,
      updatedAt: now,
    })
    .where(eq(creatorEmailQuotas.creatorProfileId, creatorProfileId))
    .returning();

  return updated ?? null;
}

/**
 * Reset expired daily quotas (for cron job cleanup)
 */
export async function resetExpiredDailyQuotas(): Promise<number> {
  const now = new Date();
  const nextDay = getStartOfNextDay(now);

  const result = await db
    .update(creatorEmailQuotas)
    .set({
      dailySent: 0,
      dailyResetAt: nextDay,
      updatedAt: now,
    })
    .where(lt(creatorEmailQuotas.dailyResetAt, now))
    .returning({ id: creatorEmailQuotas.id });

  return result.length;
}

/**
 * Reset expired monthly quotas (for cron job cleanup)
 */
export async function resetExpiredMonthlyQuotas(): Promise<number> {
  const now = new Date();
  const nextMonth = getStartOfNextMonth(now);

  const result = await db
    .update(creatorEmailQuotas)
    .set({
      monthlySent: 0,
      monthlyResetAt: nextMonth,
      updatedAt: now,
    })
    .where(lt(creatorEmailQuotas.monthlyResetAt, now))
    .returning({ id: creatorEmailQuotas.id });

  return result.length;
}

/**
 * Get quota usage summary for a creator (for dashboard display)
 */
export async function getQuotaSummary(creatorProfileId: string): Promise<{
  daily: { used: number; limit: number; percentage: number };
  monthly: { used: number; limit: number; percentage: number };
  resetsAt: { daily: Date; monthly: Date };
} | null> {
  const quota = await getOrCreateQuota(creatorProfileId);

  if (!quota) return null;

  return {
    daily: {
      used: quota.dailySent,
      limit: quota.dailyLimit,
      percentage: Math.round((quota.dailySent / quota.dailyLimit) * 100),
    },
    monthly: {
      used: quota.monthlySent,
      limit: quota.monthlyLimit,
      percentage: Math.round((quota.monthlySent / quota.monthlyLimit) * 100),
    },
    resetsAt: {
      daily: quota.dailyResetAt,
      monthly: quota.monthlyResetAt,
    },
  };
}

/**
 * Reserve one lifetime trial email before contacting the provider. No reset and
 * no paid overage. Failed/uncertain sends retain the reservation conservatively:
 * releasing an uncertain provider outcome could permit more than the allowance.
 */
export async function reserveTrialFanEmail(
  creatorProfileId: string
): Promise<boolean> {
  const ownerUserId = await getCreatorOwnerUserId(creatorProfileId);
  if (!ownerUserId) return false;
  const now = new Date();
  const allowance = TRIAL_NOTIFICATION_RECIPIENT_LIMIT;
  const [reserved] = await db
    .update(users)
    .set({
      trialNotificationsSent: drizzleSql`${users.trialNotificationsSent} + 1`,
      billingVersion: drizzleSql`${users.billingVersion} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(users.id, ownerUserId),
        eq(users.plan, 'trial'),
        gt(users.trialEndsAt, now),
        gte(users.trialNotificationsSent, 0),
        lt(users.trialNotificationsSent, allowance)
      )
    )
    .returning({ id: users.id });
  return Boolean(reserved);
}

/**
 * Fan release emails Pro includes per artist per calendar month (UTC).
 *
 * Correctness ceiling, set 2026-11-28 by the release-email build; not
 * advertised (the public offer's fanSends.recurringAllowance stays null until
 * real sends open). A send past it is never delivered: it is cancelled and
 * counted in release_email_monthly_usage.overage_count for later billing.
 * Decided 2026-11-28 (Tim, option A): 5,000 included, then $2 per extra
 * 1,000 (RELEASE_EMAIL_OVERAGE_CENTS_PER_THOUSAND). Real sends stay off until
 * the Golden Path is certified; overage is counted, not yet charged.
 * Then: move both numbers into the public offer (lib/config/plan-prices.ts)
 * and meter overage_count to Stripe.
 */
export const PRO_RELEASE_EMAILS_PER_MONTH = 5_000;

/** Overage price for fan release emails past the monthly allowance: $2 per 1,000. */
export const RELEASE_EMAIL_OVERAGE_CENTS_PER_THOUSAND = 200;

/** UTC calendar month key, e.g. `2026-11`. */
export function releaseEmailPeriod(now: Date): string {
  return now.toISOString().slice(0, 7);
}

export type ReleaseEmailReservation =
  | { readonly reserved: true; readonly includedSent: number }
  | { readonly reserved: false; readonly overageCount: number };

/**
 * Reserve one included release email before the provider is contacted.
 *
 * One conditional upsert: the counter only moves while it is below the cap,
 * so concurrent senders cannot pass it. A refused send adds one to the
 * month's overage count. Like the trial allowance, a reservation is kept when
 * the provider outcome is a failure or unknown: releasing it could let more
 * than the cap through.
 */
export async function reserveIncludedReleaseEmail(
  creatorProfileId: string,
  now: Date = new Date(),
  cap: number = PRO_RELEASE_EMAILS_PER_MONTH
): Promise<ReleaseEmailReservation> {
  const periodMonth = releaseEmailPeriod(now);
  const usage = releaseEmailMonthlyUsage;
  if (cap > 0) {
    const [reserved] = await db
      .insert(usage)
      .values({
        creatorProfileId,
        periodMonth,
        includedSent: 1,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [usage.creatorProfileId, usage.periodMonth],
        set: {
          includedSent: drizzleSql`${usage.includedSent} + 1`,
          updatedAt: now,
        },
        setWhere: drizzleSql`${usage.includedSent} < ${cap}`,
      })
      .returning({ includedSent: usage.includedSent });
    if (reserved)
      return { reserved: true, includedSent: reserved.includedSent };
  }

  const [overage] = await db
    .insert(usage)
    .values({ creatorProfileId, periodMonth, overageCount: 1, updatedAt: now })
    .onConflictDoUpdate({
      target: [usage.creatorProfileId, usage.periodMonth],
      set: {
        overageCount: drizzleSql`${usage.overageCount} + 1`,
        updatedAt: now,
      },
    })
    .returning({ overageCount: usage.overageCount });
  return { reserved: false, overageCount: overage?.overageCount ?? 0 };
}

/** This month's included sends, remaining allowance and overage for one artist. */
export async function getReleaseEmailMonthlyUsage(
  creatorProfileId: string,
  now: Date = new Date()
): Promise<{
  readonly periodMonth: string;
  readonly cap: number;
  readonly includedSent: number;
  readonly remaining: number;
  readonly overageCount: number;
}> {
  const periodMonth = releaseEmailPeriod(now);
  const [row] = await db
    .select({
      includedSent: releaseEmailMonthlyUsage.includedSent,
      overageCount: releaseEmailMonthlyUsage.overageCount,
    })
    .from(releaseEmailMonthlyUsage)
    .where(
      and(
        eq(releaseEmailMonthlyUsage.creatorProfileId, creatorProfileId),
        eq(releaseEmailMonthlyUsage.periodMonth, periodMonth)
      )
    )
    .limit(1);
  const includedSent = row?.includedSent ?? 0;
  return {
    periodMonth,
    cap: PRO_RELEASE_EMAILS_PER_MONTH,
    includedSent,
    remaining: Math.max(0, PRO_RELEASE_EMAILS_PER_MONTH - includedSent),
    overageCount: row?.overageCount ?? 0,
  };
}
