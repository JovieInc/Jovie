import 'server-only';

import { sql as drizzleSql } from 'drizzle-orm';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { CLAIM_VERIFICATION_SETTINGS_KEY } from './claim-verification';

/**
 * A decision reserves the claim before any side effect (Stripe refund, identity
 * link), so approve and reject can never both run. A decision that crashes
 * mid-flight frees the claim after this long.
 */
export const CLAIM_DECISION_LEASE_MS = 10 * 60 * 1000;

/** Where a claim keeps the lease that stops two decisions running at once. */
export const DECISION_LEASE_KEY = 'decisionLease';

export const claimStatusSql = drizzleSql`${creatorProfiles.settings}->${CLAIM_VERIFICATION_SETTINGS_KEY}->>'status'`;
export const claimLeaseSql = drizzleSql`${creatorProfiles.settings}->${CLAIM_VERIFICATION_SETTINGS_KEY}->${DECISION_LEASE_KEY}`;

export function holdsDecisionLease(leaseId: string) {
  return drizzleSql`${claimLeaseSql}->>'id' = ${leaseId}`;
}

/** Settings with the transient lease removed, so it never reaches a record. */
export function withoutDecisionLease(
  settings: unknown
): Record<string, unknown> {
  const base =
    settings && typeof settings === 'object' && !Array.isArray(settings)
      ? (settings as Record<string, unknown>)
      : {};
  const raw = base[CLAIM_VERIFICATION_SETTINGS_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const { [DECISION_LEASE_KEY]: _lease, ...record } = raw as Record<
    string,
    unknown
  >;
  return { ...base, [CLAIM_VERIFICATION_SETTINGS_KEY]: record };
}

export class ClaimDecisionLeaseLostError extends Error {
  constructor() {
    super('Claim decision lease lost before the decision was recorded');
    this.name = 'ClaimDecisionLeaseLostError';
  }
}
