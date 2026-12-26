import 'server-only';

import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { captureError } from '@/lib/error-tracking';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import {
  privateCatalog,
  removePrivateMatchFields,
} from '@/lib/onboarding/claim-profile-settings';
import {
  CLAIM_VERIFICATION_SETTINGS_KEY,
  type ClaimVerificationRecord,
  withClaimVerification,
} from './claim-verification';

/**
 * A decision reserves the claim before any side effect (Stripe refund, identity
 * link), so approve and reject can never both run. A decision that crashes
 * mid-flight frees the claim after this long.
 */
export const CLAIM_DECISION_LEASE_MS = 10 * 60 * 1000;
const DECISION_LEASE_KEY = 'decisionLease';

const claimStatusSql = drizzleSql`${creatorProfiles.settings}->${CLAIM_VERIFICATION_SETTINGS_KEY}->>'status'`;
const claimLeaseSql = drizzleSql`${creatorProfiles.settings}->${CLAIM_VERIFICATION_SETTINGS_KEY}->${DECISION_LEASE_KEY}`;

export function holdsDecisionLease(leaseId: string) {
  return drizzleSql`${claimLeaseSql}->>'id' = ${leaseId}`;
}

/**
 * False once the artist pays or sends proof mid-decision, so neither is lost
 * and the reviewer decides again having seen it.
 */
export function claimFactsUnchanged(
  seen: Pick<ClaimVerificationRecord, 'paidAt' | 'proofSentAt'>
) {
  const claim = drizzleSql`${creatorProfiles.settings}->${CLAIM_VERIFICATION_SETTINGS_KEY}`;
  return drizzleSql`(${claim}->>'paidAt' IS NOT DISTINCT FROM ${seen.paidAt}::text AND ${claim}->>'proofSentAt' IS NOT DISTINCT FROM ${seen.proofSentAt ?? null}::text)`;
}

/** Settings with the transient lease removed, so it never reaches a record. */
function withoutDecisionLease(settings: unknown): Record<string, unknown> {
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

/**
 * Atomically reserve a pending claim for one decision. Returns the settings as
 * locked (fresh, not a stale snapshot), or null when the claim is no longer
 * pending or another live decision holds it.
 */
export async function reserveClaimDecision(input: {
  readonly profileId: string;
  readonly leaseId: string;
  readonly now: Date;
}): Promise<Record<string, unknown> | null> {
  const staleBefore = new Date(
    input.now.getTime() - CLAIM_DECISION_LEASE_MS
  ).toISOString();
  const lease = JSON.stringify({
    id: input.leaseId,
    at: input.now.toISOString(),
  });
  const [row] = await db
    .update(creatorProfiles)
    .set({
      settings: drizzleSql`jsonb_set(${creatorProfiles.settings}, ARRAY[${CLAIM_VERIFICATION_SETTINGS_KEY}, ${DECISION_LEASE_KEY}]::text[], ${lease}::jsonb)`,
    })
    .where(
      and(
        eq(creatorProfiles.id, input.profileId),
        drizzleSql`${claimStatusSql} = 'pending_verification'`,
        drizzleSql`(${claimLeaseSql} IS NULL OR (${claimLeaseSql}->>'at')::timestamptz < ${staleBefore}::timestamptz)`
      )
    )
    .returning({ settings: creatorProfiles.settings });
  return row ? withoutDecisionLease(row.settings) : null;
}

/** Free the claim after a decision that changed nothing, so it can be retried. */
export async function releaseClaimDecision(
  profileId: string,
  leaseId: string
): Promise<void> {
  try {
    await db
      .update(creatorProfiles)
      .set({
        settings: drizzleSql`${creatorProfiles.settings} #- ARRAY[${CLAIM_VERIFICATION_SETTINGS_KEY}, ${DECISION_LEASE_KEY}]::text[]`,
      })
      .where(
        and(eq(creatorProfiles.id, profileId), holdsDecisionLease(leaseId))
      );
  } catch (error) {
    // The lease expires on its own; a retry works after CLAIM_DECISION_LEASE_MS.
    await captureError('Claim decision lease release failed', error, {
      route: 'lib/claim/claim-decision-lease.server',
    });
  }
}

export class ClaimDecisionLeaseLostError extends Error {
  constructor() {
    super('Claim decision lease lost before the decision was recorded');
    this.name = 'ClaimDecisionLeaseLostError';
  }
}

export async function recordRejection(
  profileId: string,
  settings: Record<string, unknown>,
  next: ClaimVerificationRecord,
  current: ClaimVerificationRecord,
  leaseId: string,
  now: Date
) {
  const where = and(
    eq(creatorProfiles.id, profileId),
    holdsDecisionLease(leaseId),
    claimFactsUnchanged(current)
  );
  const receipt = privateCatalog(settings);
  if (!receipt || receipt.artistId !== current.spotifyArtistId) {
    const [recorded] = await db
      .update(creatorProfiles)
      .set({ settings: withClaimVerification(settings, next), updatedAt: now })
      .where(where)
      .returning({ id: creatorProfiles.id });
    if (!recorded) throw new ClaimDecisionLeaseLostError();
    return;
  }
  await withSystemIngestionSession(async tx => {
    const [profile] = await tx
      .select()
      .from(creatorProfiles)
      .where(where)
      .limit(1)
      .for('update');
    if (!profile || profile.spotifyId) throw new ClaimDecisionLeaseLostError();
    const { removePrivateCatalog } = await import(
      '@/lib/onboarding/catalog-preview.server'
    );
    await removePrivateCatalog(
      tx,
      profileId,
      receipt.artistId,
      profile.usernameNormalized
    );
    const {
      privateCatalog: _receipt,
      signupMatch: _match,
      onboarding,
      ...rest
    } = profile.settings ?? {};
    const {
      catalogPreview: _preview,
      selectedSpotifyArtistId: _id,
      selectedSpotifyArtistName: _name,
      socialLinks: _links,
      ...kept
    } = onboarding as Record<string, unknown>;
    const [recorded] = await tx
      .update(creatorProfiles)
      .set({
        ...removePrivateMatchFields(profile, receipt),
        settings: withClaimVerification({ ...rest, onboarding: kept }, next),
        updatedAt: now,
      })
      .where(where)
      .returning({ id: creatorProfiles.id });
    if (!recorded) throw new ClaimDecisionLeaseLostError();
  });
}
