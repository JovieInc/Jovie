import { profilePublication } from '@/lib/profile/publication';
import 'server-only';

import { randomUUID } from 'node:crypto';
import { and, sql as drizzleSql, eq, ne } from 'drizzle-orm';
import { BASE_URL } from '@/constants/domains';
import { recordArtistOfferStage } from '@/lib/acquisition/artist-offer-funnel.server';
import { invalidateProfileCache } from '@/lib/cache/profile';
import { invalidateReleaseCaches } from '@/lib/cache/releases';
import { type DbOrTransaction, db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { type CreatorProfile, creatorProfiles } from '@/lib/db/schema/profiles';
import { syncReleasesFromSpotify } from '@/lib/discography/spotify-import';
import { captureError } from '@/lib/error-tracking';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import {
  privateCatalog,
  removePrivateMatchFields,
} from '@/lib/onboarding/claim-profile-settings';
import { summerCardId } from '@/lib/ovie/summer-card-digest';
import {
  decideSummerCard,
  fileSummerCard,
} from '@/lib/ovie/summer-card-filing.server';
import { isReservedPublicProfileIdentity } from '@/lib/profile/public-profile-identity-policy';
import {
  lockSpotifyProfileIdentity,
  SpotifyProfileIdentityConflictError,
} from '@/lib/profile/spotify-profile-identity';
import { refundFirstMonthAndCancel } from '@/lib/stripe/claim-rejection-refund';
import { logger } from '@/lib/utils/logger';
import { proofReviewFacts, proofReviewLines } from './artist-proof';
import {
  ClaimDecisionLeaseLostError,
  claimFactsUnchanged,
  holdsDecisionLease,
  releaseClaimDecision,
  reserveClaimDecision,
} from './claim-decision-lease.server';
import {
  CLAIM_VERIFICATION_CARD_PREFIX,
  CLAIM_VERIFICATION_SETTINGS_KEY,
  type ClaimVerificationDecision,
  type ClaimVerificationRecord,
  type ClaimVerificationStatus,
  decideClaimVerificationRecord,
  readClaimVerification,
  withClaimVerification,
} from './claim-verification';

/**
 * Minimal operator review for held high-reach claims: a decision card in the
 * admin Ovie inbox, an admin list, approve (link the artist) and reject
 * (refund first month + cancel; explicit operator decision only).
 */
export function claimVerificationCardKey(profileId: string, round = 0): string {
  return `${CLAIM_VERIFICATION_CARD_PREFIX}${profileId}${round > 0 ? `.r${round}` : ''}`;
}

export { profileIdFromClaimCardKey } from './claim-card-key';

const NOTHING_TO_REFUND = 'there is nothing to refund.';

function httpsOnly(url: string): string | null {
  return url.startsWith('https://') ? url : null;
}

/**
 * File the review card. The payload is derived only from the stored record,
 * so webhook retries replay the same card instead of conflicting. A waiting
 * card is rewritten when the artist pays or sends proof; a decided card never
 * changes.
 */
export async function fileClaimVerificationCard(input: {
  readonly profileId: string;
  readonly handle: string;
  readonly record: ClaimVerificationRecord;
  /** Lets the operator match a support email to the request. */
  readonly requesterEmail?: string | null;
}): Promise<void> {
  const { record } = input;
  if (record.status !== 'pending_verification') return;
  const artist = record.artistName ?? record.spotifyArtistId;
  const evidence = [
    httpsOnly(`https://open.spotify.com/artist/${record.spotifyArtistId}`),
    httpsOnly(`${BASE_URL}/${input.handle}`),
  ].filter((url): url is string => url !== null);

  const result = await fileSummerCard(
    {
      idempotencyKey: claimVerificationCardKey(
        input.profileId,
        record.reopenCount ?? 0
      ),
      kind: 'decision',
      product: 'jov',
      title: `Verify artist claim: ${artist}`.slice(0, 120),
      body: [
        ...(record.proofOnly && record.paidAt === null
          ? [
              `@${input.handle} was admitted free and asked to link ${artist} (${record.reach.value.toLocaleString('en-US')} Spotify followers). Their page is private until you approve.`,
              `Account email: ${input.requesterEmail ?? 'unknown'}. Requested ${record.requestedAt}. Nothing was paid.`,
              `Approve links the artist and publishes the page. Reject keeps the page private; ${NOTHING_TO_REFUND}`,
            ]
          : [
              `@${input.handle} paid $12 and asked to link ${artist} (${record.reach.value.toLocaleString('en-US')} Spotify followers, threshold ${record.reach.threshold.toLocaleString('en-US')}).`,
              `Requested ${record.requestedAt}, paid ${record.paidAt ?? 'unknown'}.`,
              ...(input.requesterEmail
                ? [`Account email: ${input.requesterEmail}.`]
                : []),
              ...(record.paidAfterRejection
                ? [
                    'We rejected this claim before, and this payment was not refunded.',
                  ]
                : []),
              record.paymentReversedAt
                ? `That payment was refunded or disputed ${record.paymentReversedAt}. Approve links the artist to their profile. Reject leaves the artist unlinked; ${NOTHING_TO_REFUND}`
                : 'Approve links the artist to their profile. Reject refunds the first month and cancels the subscription.',
            ]),
        ...proofReviewLines(record),
      ].join('\n'),
      recommendation:
        'Approve only with ownership evidence (artist email domain, verified social, distributor account). Otherwise reject.',
      defaultIfSilent:
        'Stays pending; the artist is not linked and no refund runs.',
      recipient: null,
      amountUsd: null,
      preflightReceiptId: null,
      evidence,
      facts: proofReviewFacts(record),
      // No automatic default (coordinator decision 2026-10-21): auto-reject
      // would turn away a paying customer and auto-approve would defeat the
      // guard. The card escalates on Home at 24h and 48h instead.
      decideBy: null,
      defaultDecision: 'none',
    },
    new Date(),
    {
      // A payment, its reversal or the artist's proof changes what a waiting
      // card must say. A filing with none of them never revises, so a late one
      // cannot erase any.
      revisePending:
        record.paidAt !== null || proofReviewLines(record).length > 0,
    }
  );
  if (result.outcome === 'conflict') {
    throw new Error(
      `Claim verification card conflict for profile ${input.profileId}`
    );
  }
}

/**
 * Closes a claim's card as the system, without deciding the claim: deciding
 * can refund, email the artist and count a rejection. A card already settled
 * or never filed needs nothing. Throws when the card may still be open.
 */
export async function closeClaimVerificationCard(input: {
  readonly profileId: string;
  readonly reopenCount: number;
  readonly comment: string;
  readonly closedBy: string;
}): Promise<void> {
  const result = await decideSummerCard({
    id: summerCardId(
      claimVerificationCardKey(input.profileId, input.reopenCount)
    ),
    decision: 'reject',
    resolution: 'default',
    comment: input.comment,
    decidedBy: input.closedBy,
  });
  if (result.outcome !== 'not_found' && result.card.status === 'pending') {
    throw new Error('The card is still open');
  }
}

export interface ClaimVerificationListItem {
  readonly profileId: string;
  readonly handle: string;
  readonly userId: string | null;
  readonly email: string | null;
  readonly record: ClaimVerificationRecord;
}

export async function listClaimVerifications(
  status: ClaimVerificationStatus = 'pending_verification',
  limit = 100
): Promise<ClaimVerificationListItem[]> {
  const statusExpr = drizzleSql`${creatorProfiles.settings}->${CLAIM_VERIFICATION_SETTINGS_KEY}->>'status'`;
  const rows = await db
    .select({
      profileId: creatorProfiles.id,
      handle: creatorProfiles.usernameNormalized,
      userId: creatorProfiles.userId,
      email: users.email,
      settings: creatorProfiles.settings,
    })
    .from(creatorProfiles)
    .leftJoin(users, eq(users.id, creatorProfiles.userId))
    .where(drizzleSql`${statusExpr} = ${status}`)
    .limit(limit);

  return rows.flatMap(({ settings, ...row }) => {
    const record = readClaimVerification(settings);
    return record
      ? [
          {
            ...row,
            userId: row.userId ?? null,
            email: row.email ?? null,
            record,
          },
        ]
      : [];
  });
}

export type ClaimVerificationDecisionResult =
  | { readonly outcome: 'decided'; readonly record: ClaimVerificationRecord }
  | { readonly outcome: 'not_found' }
  | {
      readonly outcome: 'not_pending';
      readonly record: ClaimVerificationRecord;
    }
  | { readonly outcome: 'identity_conflict' }
  | { readonly outcome: 'no_subscription' }
  /** Another decision holds the claim right now; nothing was changed. */
  | { readonly outcome: 'in_progress' };

/** The live subscription, else the ended one the claim payment started. */
function refundableSubscriptionId(
  liveSubscriptionId: string | null,
  record: ClaimVerificationRecord
): string | null {
  if (liveSubscriptionId) return liveSubscriptionId;
  return record.paymentReversedAt ? null : (record.paidSubscriptionId ?? null);
}

/**
 * High-reach artists usually already have a prebuilt, unclaimed profile that
 * holds their Spotify ID. A verified claim takes the identity over: the
 * prebuilt row gives up the Spotify ID, is hidden, and records where the
 * identity went (reversible by an operator). A claimed profile, a profile
 * another account holds, or a reserved fixture identity is never released.
 */
async function releasePrebuiltSpotifyIdentity(
  tx: DbOrTransaction,
  input: { readonly spotifyArtistId: string; readonly toProfileId: string }
): Promise<string[]> {
  await lockSpotifyProfileIdentity(tx, input.spotifyArtistId);
  const holders = await tx
    .select({
      id: creatorProfiles.id,
      handle: creatorProfiles.usernameNormalized,
      isClaimed: creatorProfiles.isClaimed,
      userId: creatorProfiles.userId,
      settings: creatorProfiles.settings,
    })
    .from(creatorProfiles)
    .where(
      and(
        eq(creatorProfiles.spotifyId, input.spotifyArtistId),
        ne(creatorProfiles.id, input.toProfileId)
      )
    );

  const releasable = holders.every(
    holder =>
      holder.isClaimed !== true &&
      !holder.userId &&
      !isReservedPublicProfileIdentity(holder.handle)
  );
  if (!releasable) throw new SpotifyProfileIdentityConflictError();

  const at = new Date();
  for (const holder of holders) {
    const settings =
      holder.settings && typeof holder.settings === 'object'
        ? (holder.settings as Record<string, unknown>)
        : {};
    await tx
      .update(creatorProfiles)
      .set({
        spotifyId: null,
        spotifyUrl: null,
        isPublic: false,
        settings: {
          ...settings,
          supersededByVerifiedClaim: {
            toProfileId: input.toProfileId,
            spotifyArtistId: input.spotifyArtistId,
            at: at.toISOString(),
          },
        },
        updatedAt: at,
      })
      .where(eq(creatorProfiles.id, holder.id));
    logger.info(
      'Prebuilt profile released Spotify identity to verified claim',
      {
        fromProfileId: holder.id,
        toProfileId: input.toProfileId,
      }
    );
  }
  return holders.map(holder => holder.handle);
}

async function linkVerifiedArtist(input: {
  readonly profile: Pick<CreatorProfile, 'isPublic' | 'ownerPublicationChoice'>;
  readonly profileId: string;
  readonly settings: unknown;
  readonly next: ClaimVerificationRecord;
  readonly leaseId: string;
  readonly seen: ClaimVerificationRecord;
}): Promise<string[]> {
  const { next } = input;
  const { privateCatalog: _receipt, ...base } = input.settings as Record<
    string,
    unknown
  >;
  return withSystemIngestionSession(async tx => {
    const released = await releasePrebuiltSpotifyIdentity(tx, {
      spotifyArtistId: next.spotifyArtistId,
      toProfileId: input.profileId,
    });
    const settings = withClaimVerification(
      {
        ...base,
        spotifyArtistName: next.artistName ?? base.spotifyArtistName,
        spotifyImportStatus: 'importing',
        spotifyImportTotal: 0,
      },
      next
    );
    const [linked] = await tx
      .update(creatorProfiles)
      .set({
        spotifyId: next.spotifyArtistId,
        spotifyUrl: `https://open.spotify.com/artist/${next.spotifyArtistId}`,
        ...(await profilePublication({ current: input.profile, settings })),
        settings,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(creatorProfiles.id, input.profileId),
          holdsDecisionLease(input.leaseId),
          claimFactsUnchanged(input.seen)
        )
      )
      .returning({ id: creatorProfiles.id });
    // Rolls back the identity release too.
    if (!linked) throw new ClaimDecisionLeaseLostError();
    return released;
  });
}

async function importAfterLink(profileId: string): Promise<void> {
  try {
    await syncReleasesFromSpotify(profileId, { includeTracks: true });
  } catch (error) {
    // The link is committed; the import can be retried from the dashboard.
    await captureError(
      'Release import after claim verification failed',
      error,
      {
        route: 'lib/claim/claim-verification-review.server',
      }
    );
  }
}

/**
 * Operator decision. Approve links the artist (identity lock, same fields as
 * self-serve connect) and imports releases. Reject refunds the first month and
 * cancels the subscription, then records the decision. Only
 * `pending_verification` can be decided, so a repeated click is a no-op.
 */
export async function decideClaimVerification(input: {
  readonly profileId: string;
  readonly decision: ClaimVerificationDecision;
  readonly decidedBy: string | null;
  readonly reason?: string | null;
  /** Set when the decision came from the Summer card itself. */
  readonly fromCard?: boolean;
  readonly now?: Date;
}): Promise<ClaimVerificationDecisionResult> {
  const now = input.now ?? new Date();
  const [row] = await db
    .select({
      handle: creatorProfiles.usernameNormalized,
      settings: creatorProfiles.settings,
      userId: creatorProfiles.userId,
      subscriptionId: users.stripeSubscriptionId,
      isPublic: creatorProfiles.isPublic,
      ownerPublicationChoice: creatorProfiles.ownerPublicationChoice,
    })
    .from(creatorProfiles)
    .leftJoin(users, eq(users.id, creatorProfiles.userId))
    .where(eq(creatorProfiles.id, input.profileId))
    .limit(1);
  if (!row) return { outcome: 'not_found' };

  const snapshot = readClaimVerification(row.settings);
  if (!snapshot) return { outcome: 'not_found' };
  if (snapshot.status !== 'pending_verification') {
    return { outcome: 'not_pending', record: snapshot };
  }
  // A paid high-reach request must have its subscription to refund. A
  // proof-only request may or may not have one: it is free to admit, and the
  // artist may have paid since (checkout is allowed while proof is pending).
  if (
    input.decision === 'reject' &&
    snapshot.paidAt !== null &&
    !snapshot.paymentReversedAt &&
    !refundableSubscriptionId(row.subscriptionId, snapshot)
  ) {
    return { outcome: 'no_subscription' };
  }

  // Reserve before side effects because concurrent decisions can share a snapshot.
  const leaseId = randomUUID();
  const settings = await reserveClaimDecision({
    profileId: input.profileId,
    leaseId,
    now,
  });
  if (!settings) return { outcome: 'in_progress' };
  const current = readClaimVerification(settings);
  if (!current) {
    await releaseClaimDecision(input.profileId, leaseId);
    return { outcome: 'not_found' };
  }

  let next: ClaimVerificationRecord | null = null;
  let releasedHandles: string[] = [];
  let refundId: string | null = null;
  let refundedSubscriptionId: string | null = null;
  try {
    // Paid high-reach and paying proof-only artists get the same remedy: the
    // first month is refunded and the subscription is cancelled, as the terms
    // at checkout promise.
    const subscriptionId = refundableSubscriptionId(
      row.subscriptionId,
      current
    );
    if (
      input.decision === 'reject' &&
      subscriptionId &&
      (current.paidAt !== null || current.proofOnly === true)
    ) {
      const refund = await refundFirstMonthAndCancel({
        subscriptionId,
        // Per subscription: a profile re-requested and rejected again inside
        // Stripe's 24h idempotency window refunds its own charge.
        idempotencyKey: `claim-verification-reject:${input.profileId}:${subscriptionId}`,
      });
      refundId = refund.refundId;
      refundedSubscriptionId = subscriptionId;
    }

    next = decideClaimVerificationRecord(current, {
      decision: input.decision,
      decidedAt: now,
      decidedBy: input.decidedBy,
      reason: input.reason ?? null,
      refundId,
      refundedSubscriptionId,
    });
    if (!next) {
      await releaseClaimDecision(input.profileId, leaseId);
      return { outcome: 'not_pending', record: current };
    }

    if (input.decision === 'approve') {
      try {
        releasedHandles = await linkVerifiedArtist({
          profile: row,
          profileId: input.profileId,
          settings,
          next,
          leaseId,
          seen: current,
        });
      } catch (error) {
        if (error instanceof SpotifyProfileIdentityConflictError) {
          await releaseClaimDecision(input.profileId, leaseId);
          return { outcome: 'identity_conflict' };
        }
        throw error;
      }
    } else {
      await recordRejection(
        input.profileId,
        settings,
        next,
        current,
        leaseId,
        now
      );
    }
  } catch (error) {
    // Nothing was recorded: free the claim so the operator can retry. A
    // retried reject reuses the Stripe idempotency key, so it never refunds
    // twice.
    await releaseClaimDecision(input.profileId, leaseId);
    // The artist paid or sent proof while this decision ran, or another
    // decision took over. The reviewer decides again on the claim as it stands.
    if (error instanceof ClaimDecisionLeaseLostError) {
      return { outcome: 'in_progress' };
    }
    throw error;
  }
  if (!next) return { outcome: 'not_pending', record: current };

  logger.info('Claim verification decided', {
    profileId: input.profileId,
    decision: input.decision,
    refundId,
  });

  await recordArtistOfferStage(
    next.acquisitionId,
    input.decision === 'approve' ? 'claim-verified' : 'claim-rejected',
    now
  );

  if (!input.fromCard) {
    // Keep Tim's queue truthful when the decision came from the admin API.
    try {
      await decideSummerCard({
        id: summerCardId(
          claimVerificationCardKey(input.profileId, current.reopenCount ?? 0)
        ),
        decision: input.decision,
        comment: input.reason ?? null,
        decidedBy: input.decidedBy,
      });
    } catch (error) {
      await captureError('Claim verification card sync failed', error, {
        route: 'lib/claim/claim-verification-review.server',
      });
    }
  }

  if (input.decision === 'reject' && row.userId && privateCatalog(settings))
    invalidateReleaseCaches(row.userId, input.profileId);

  if (input.decision === 'approve') {
    await importAfterLink(input.profileId);
    await Promise.allSettled(
      [row.handle, ...releasedHandles].map(handle =>
        invalidateProfileCache(handle, null, { privacyChanged: true })
      )
    );
  }

  return { outcome: 'decided', record: next };
}

async function recordRejection(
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
    await removePrivateCatalog(tx, profileId, receipt.artistId);
    const {
      privateCatalog: _receipt,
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
