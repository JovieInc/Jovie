/**
 * Release emails to fans: who gets them, and how many a month.
 *
 * EVENT: Tim, 2026-11-28 — release emails to fans come with the paid Pro plan,
 * capped at a monthly send count, with an extra charge above the cap later.
 * Real delivery stays closed by the audience-delivery policy
 * (lib/outbound/audience-effect-policy.ts) until the Golden Path is certified;
 * this module decides access and applies the cap (quota.ts) at send time.
 */
import {
  getEntitlements,
  type PlanEntitlements,
  resolveCanonicalPlanId,
} from '@/lib/entitlements/registry';
import {
  PRO_RELEASE_EMAILS_PER_MONTH,
  reserveIncludedReleaseEmail,
} from '@/lib/notifications/quota';
import type {
  NotificationChannelResult,
  NotificationDispatchResult,
  SenderContext,
} from '@/types/notifications';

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

/**
 * Paid plans that include release emails, derived from the plan registry:
 * Pro, and legacy Max (a superset of Pro). Price provenance does not matter
 * here, unlike legacy fan sends (lib/entitlements/creator-plan.ts).
 */
export function planIncludesReleaseEmails(plan: string): boolean {
  const canonical = resolveCanonicalPlanId(plan);
  if (!canonical || canonical === 'trial') return false;
  return getEntitlements(canonical).booleans.canSendNotifications;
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
