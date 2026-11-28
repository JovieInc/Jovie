/**
 * Release emails to fans: who gets them, and how many a month.
 *
 * EVENT: Tim, 2026-11-28 — release emails to fans come with the paid Pro plan,
 * capped at a monthly send count, with an extra charge above the cap later.
 * Real delivery stays closed by the audience-delivery policy
 * (lib/outbound/audience-effect-policy.ts) until the Golden Path is certified;
 * this module only decides access and enforces the cap at send time.
 */
import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { releaseEmailMonthlyUsage } from '@/lib/db/schema/sender';
import {
  ENTITLEMENT_REGISTRY,
  type PlanEntitlements,
  type PlanId,
} from '@/lib/entitlements/registry';
import type {
  NotificationChannelResult,
  NotificationDispatchResult,
  SenderContext,
} from '@/types/notifications';

/**
 * Fan release emails Pro includes per artist per calendar month (UTC).
 *
 * Correctness ceiling, set 2026-11-28 by the release-email build; not
 * advertised (the public offer's fanSends.recurringAllowance stays null until
 * real sends open). A send past it is never delivered: it is cancelled and
 * counted in release_email_monthly_usage.overage_count for later billing.
 * Ship now: 5,000. Re-evaluate when the overage price is decided.
 * Then: move the number into the public offer (lib/config/plan-prices.ts).
 */
export const PRO_RELEASE_EMAILS_PER_MONTH = 5_000;

/** Skip detail the send path returns when the monthly cap refuses a send. */
export const RELEASE_EMAIL_CAP_REACHED = 'release_email_monthly_cap_reached';

/** What a Free artist sees instead of an error. */
export const RELEASE_EMAIL_UPGRADE_REASON =
  'Release emails to fans are included with Pro. Upgrade to send them.';

export type ReleaseEmailAccess =
  | { readonly state: 'included'; readonly monthlyCap: number }
  | { readonly state: 'trial' }
  | {
      readonly state: 'upgrade_required';
      readonly requiredPlan: 'pro';
      readonly message: string;
    };

/**
 * Paid plans (Pro, and legacy Max, which includes Pro) get the monthly
 * allowance. A trial keeps its lifetime allowance (reserveTrialFanEmail).
 * Everyone else gets an upgrade state, never an error.
 */
export function getReleaseEmailAccess(
  entry: Parameters<typeof sendsReleaseEmails>[0]
): ReleaseEmailAccess {
  if (!sendsReleaseEmails(entry)) {
    return {
      state: 'upgrade_required',
      requiredPlan: 'pro',
      message: RELEASE_EMAIL_UPGRADE_REASON,
    };
  }
  if (entry.plan === 'trial') return { state: 'trial' };
  return { state: 'included', monthlyCap: PRO_RELEASE_EMAILS_PER_MONTH };
}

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

/**
 * Paid plans that include release emails, derived from the plan registry:
 * Pro, and legacy Max (a superset of Pro). Price provenance does not matter
 * here, unlike legacy fan sends (lib/entitlements/creator-plan.ts).
 */
export function planIncludesReleaseEmails(plan: string): boolean {
  if (plan === 'trial' || !Object.hasOwn(ENTITLEMENT_REGISTRY, plan)) {
    return false;
  }
  return ENTITLEMENT_REGISTRY[plan as PlanId].booleans.canSendNotifications;
}

/** Can this creator's release reach its fans by email (trial included)? */
export function sendsReleaseEmails(entry: {
  readonly plan: string;
  readonly entitlements: {
    readonly booleans: { readonly canSendNotifications: boolean };
  };
}): boolean {
  return (
    entry.entitlements.booleans.canSendNotifications ||
    planIncludesReleaseEmails(entry.plan)
  );
}

/**
 * Send-path gate for paid plans. `undefined`: not a paid send, the caller
 * applies the trial or refusal rules. `null`: send. A skipped result: refused
 * at the monthly cap. Only fan release emails are capped and only they reach
 * the current Pro offer; other paid fan sends keep the legacy capability.
 */
export async function paidFanSendGate(
  sender: SenderContext,
  channel: 'email' | 'sms',
  plan: string,
  entitlements: Pick<PlanEntitlements, 'booleans'>
): Promise<NotificationChannelResult | null | undefined> {
  if (plan === 'trial') return undefined;
  const legacy = entitlements.booleans.canSendNotifications;
  const releaseEmail =
    channel === 'email' && sender.emailType === 'release_notification';
  if (!releaseEmail) return legacy ? null : undefined;
  if (!legacy && !planIncludesReleaseEmails(plan)) return undefined;
  const reservation = await reserveIncludedReleaseEmail(
    sender.creatorProfileId
  );
  return reservation.reserved
    ? null
    : {
        channel: 'email',
        status: 'skipped',
        detail: RELEASE_EMAIL_CAP_REACHED,
      };
}

/** How a release email dispatch result lands on its fan notification row. */
export function releaseEmailSendOutcome(result: NotificationDispatchResult): {
  readonly status: 'sent' | 'failed' | 'cancelled';
  readonly error: string | null;
  readonly result: 'sent' | 'failed' | 'skipped';
} {
  if (result.delivered.length > 0) {
    return { status: 'sent', error: null, result: 'sent' };
  }
  if (result.skipped.some(r => r.detail === RELEASE_EMAIL_CAP_REACHED)) {
    return {
      status: 'cancelled',
      error: 'Monthly release email cap reached; counted as overage',
      result: 'skipped',
    };
  }
  return {
    status: 'failed',
    error: result.errors[0]?.error ?? 'Unknown error',
    result: 'failed',
  };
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
