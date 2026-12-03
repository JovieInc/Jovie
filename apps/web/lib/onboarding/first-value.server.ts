import 'server-only';

import { createHash } from 'node:crypto';
import type { AccountClass } from '@/lib/accounts/account-class';
import { isInternalAccount } from '@/lib/accounts/internal-account';
import { getRetentionDays } from '@/lib/analytics/data-retention';
import type { AccountMetricCohort } from '@/lib/utils/email';

export interface OnboardingMetricActor {
  readonly email: string | null;
  readonly accountClass: AccountClass | null;
  readonly isAdmin: boolean;
}

/** Identity is stable per owner/profile, never per request or document. */
export function onboardingValueIdentity(
  userId: string,
  profileId: string
): string {
  return createHash('sha256').update(`${userId}:${profileId}`).digest('hex');
}

export function onboardingMetricCohort(
  actor: OnboardingMetricActor
): AccountMetricCohort {
  if (actor.isAdmin || isInternalAccount(actor)) return 'synthetic';
  return actor.email?.trim() ? 'customer' : 'unattributed';
}

/** Never reopen new-onboarding eligibility when an analytics receipt expires. */
export function isOnboardingMetricWindowOpen(
  completedAt: Date | null,
  now = new Date()
): boolean {
  if (getRetentionDays() < 7 || !completedAt) return false;
  const elapsed = now.getTime() - completedAt.getTime();
  return (
    Number.isFinite(elapsed) &&
    elapsed >= 0 &&
    elapsed <= 7 * 24 * 60 * 60 * 1000
  );
}
