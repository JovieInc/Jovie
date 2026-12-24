import 'server-only';

import { desc, eq } from 'drizzle-orm';
import { recordArtistOfferStage } from '@/lib/acquisition/artist-offer-funnel.server';
import { generateProofCode } from '@/lib/claim/proof-code';
import { db } from '@/lib/db';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { captureError } from '@/lib/error-tracking';
import { scheduleAfter } from '@/lib/next/schedule-after';
import { isSpotifyAvailable, spotifyClient } from '@/lib/spotify';
import { logger } from '@/lib/utils/logger';
import {
  markClaimPaymentReversed,
  markClaimVerificationPaid,
} from './claim-payment';
import {
  buildClaimVerificationRequest,
  type ClaimVerificationRecord,
  isClaimVerificationOpen,
  readClaimVerification,
  requiresClaimVerification,
  withClaimVerification,
} from './claim-verification';
import {
  buildReachHold,
  isReachHold,
  isUnknownClaimReach,
  UNKNOWN_CLAIM_REACH,
} from './reach-hold';
import { queueClaimReachRecheck } from './reach-recheck-queue.server';

/**
 * Lazy: the review module pulls in Stripe, release import and the Ovie card
 * store, which the onboarding/dashboard callers of this module never need.
 */
async function fileClaimVerificationCard(
  input: Parameters<
    typeof import('./claim-verification-review.server').fileClaimVerificationCard
  >[0]
): Promise<void> {
  const review = await import('./claim-verification-review.server');
  await review.fileClaimVerificationCard(input);
}

export interface ArtistReach {
  /** Spotify followers; null when unknown. */
  readonly followers: number | null;
  readonly name: string | null;
  /** Spotify was configured but did not answer; the reach is unconfirmed. */
  readonly unavailable?: boolean;
}

/**
 * Current reach for a Spotify artist: a stored count on any Jovie profile for
 * that artist when present, otherwise one Spotify lookup. Returns
 * `followers: null` when neither source answers, with `unavailable` when
 * Spotify was asked and failed; callers decide whether that fails closed.
 */
export async function lookupArtistReach(
  spotifyArtistId: string
): Promise<ArtistReach> {
  const [stored] = await db
    .select({
      followers: creatorProfiles.spotifyFollowers,
      name: creatorProfiles.displayName,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.spotifyId, spotifyArtistId))
    .orderBy(desc(creatorProfiles.spotifyFollowers))
    .limit(1);

  if (typeof stored?.followers === 'number') {
    return { followers: stored.followers, name: stored.name ?? null };
  }
  if (!isSpotifyAvailable()) {
    return { followers: null, name: stored?.name ?? null };
  }
  try {
    const artist = await spotifyClient.getArtist(spotifyArtistId);
    return {
      followers: artist.followerCount,
      name: stored?.name ?? artist.name ?? null,
    };
  } catch (error) {
    logger.warn('Claim reach lookup failed', {
      error: error instanceof Error ? error.message : 'unknown',
    });
    return { followers: null, name: stored?.name ?? null, unavailable: true };
  }
}

/**
 * Decide whether attaching this Spotify identity must wait for verification.
 * Returns the reach when it does, null when the self-serve flow may continue.
 * Fails closed: when Spotify was asked and failed, returns
 * `UNKNOWN_CLAIM_REACH`, which `requestClaimVerification` stores as a reach
 * hold that finishes once Spotify answers (`reach-hold.ts`).
 */
export async function getClaimVerificationReach(
  spotifyArtistId: string
): Promise<number | null> {
  const { followers, unavailable } = await lookupArtistReach(spotifyArtistId);
  if (unavailable) return UNKNOWN_CLAIM_REACH;
  return requiresClaimVerification(followers) ? followers : null;
}

/** The operator matches the support email to the request by this address. */
async function readRequesterEmail(profileId: string): Promise<string | null> {
  try {
    const [profile] = await db
      .select({ userId: creatorProfiles.userId })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, profileId))
      .limit(1);
    if (!profile?.userId) return null;
    const [owner] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, profile.userId))
      .limit(1);
    return owner?.email ?? null;
  } catch {
    // The card is still filed without it; the operator can look it up.
    return null;
  }
}

/**
 * File the operator review card for a self-serve private claim after the
 * response, so the claim request never waits on the card store. Filing is
 * idempotent per profile; never throws.
 */
export function scheduleClaimVerificationCard(input: {
  readonly profileId: string;
  readonly handle: string;
  readonly record: ClaimVerificationRecord;
}): void {
  if (input.record.status !== 'pending_verification') return;
  scheduleAfter(async () => {
    try {
      await fileClaimVerificationCard({
        ...input,
        requesterEmail: await readRequesterEmail(input.profileId),
      });
    } catch (error) {
      await captureError('Claim verification card filing failed', error, {
        action: 'scheduleClaimVerificationCard',
        creatorProfileId: input.profileId,
      });
    }
  });
}

/** Serialize payment with reach resolution, retaining the current proof and settings. */
async function persistClaimChange(input: {
  profileId: string;
  expected: ClaimVerificationRecord;
  expectedUserId?: string | null;
  change: (current: ClaimVerificationRecord) => ClaimVerificationRecord | null;
}) {
  return runAtomicDbOperation(
    async tx => {
      const [row] = await tx
        .select({
          settings: creatorProfiles.settings,
          handle: creatorProfiles.usernameNormalized,
          userId: creatorProfiles.userId,
        })
        .from(creatorProfiles)
        .where(eq(creatorProfiles.id, input.profileId))
        .for('update')
        .limit(1);
      const current = row ? readClaimVerification(row.settings) : null;
      if (
        !row ||
        !current ||
        current.spotifyArtistId !== input.expected.spotifyArtistId ||
        current.requestedAt !== input.expected.requestedAt ||
        (input.expectedUserId !== undefined &&
          row.userId !== input.expectedUserId)
      )
        return null;
      const next = input.change(current);
      if (next)
        await tx
          .update(creatorProfiles)
          .set({
            settings: withClaimVerification(row.settings, next),
            updatedAt: new Date(),
          })
          .where(eq(creatorProfiles.id, input.profileId));
      return {
        record: next ?? current,
        transitioned: Boolean(next),
        handle: row.handle,
      };
    },
    { actorId: 'claim-payment', system: true, retry: 'never' }
  );
}

/**
 * Store a verification request on the requester's own profile instead of
 * attaching the artist identity. Idempotent for the same artist: an existing
 * open or decided request keeps its timestamps.
 */
export async function requestClaimVerification(input: {
  readonly profileId: string;
  readonly spotifyArtistId: string;
  readonly artistName: string | null;
  readonly reach: number;
  readonly paid: boolean;
  /** Admission proof request: open for review now, private page, no payment. */
  readonly proofOnly?: boolean;
  /** Consented journey id; records `pending-verification` when paid. */
  readonly acquisitionId?: string | null;
  readonly now?: Date;
}): Promise<ClaimVerificationRecord> {
  const now = input.now ?? new Date();
  const [row] = await db
    .select({
      settings: creatorProfiles.settings,
      handle: creatorProfiles.usernameNormalized,
      userId: creatorProfiles.userId,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, input.profileId))
    .limit(1);
  if (!row) throw new Error('Profile not found');

  const existing = readClaimVerification(row.settings);
  // A different artist never overwrites a request that is open or paid: that
  // would wipe a payment timestamp and its refund path.
  if (
    existing &&
    existing.spotifyArtistId !== input.spotifyArtistId &&
    (existing.paidAt !== null ||
      existing.status === 'pending_verification' ||
      existing.status === 'awaiting_payment')
  ) {
    return existing;
  }
  // An admission for the same artist as an open request becomes proof-only:
  // private until verified, open for review now. A payment already recorded
  // stays, so a paying artist is not left without a way to prove ownership.
  if (
    existing &&
    existing.spotifyArtistId === input.spotifyArtistId &&
    isClaimVerificationOpen(existing) &&
    input.proofOnly &&
    !existing.proofOnly
  ) {
    const merged: ClaimVerificationRecord = {
      ...existing,
      status: 'pending_verification',
      proofOnly: true,
      proofCode: existing.proofCode ?? generateProofCode(),
    };
    await db
      .update(creatorProfiles)
      .set({
        settings: withClaimVerification(row.settings, merged),
        updatedAt: new Date(),
      })
      .where(eq(creatorProfiles.id, input.profileId));
    if (isReachHold(merged)) {
      await queueClaimReachRecheck(input.profileId, input.spotifyArtistId);
    } else {
      await fileClaimVerificationCard({
        profileId: input.profileId,
        handle: row.handle,
        record: merged,
        requesterEmail: await readRequesterEmail(input.profileId),
      });
    }
    return merged;
  }
  if (existing && existing.spotifyArtistId === input.spotifyArtistId) {
    const receipt = input.paid
      ? await persistClaimChange({
          profileId: input.profileId,
          expected: existing,
          expectedUserId: row.userId,
          change: current =>
            markClaimVerificationPaid(current, now, input.acquisitionId),
        })
      : { record: existing, transitioned: false, handle: row.handle };
    if (!receipt)
      throw new Error('Claim verification changed while recording payment');
    if (receipt.transitioned) {
      await recordArtistOfferStage(
        input.acquisitionId,
        'pending-verification',
        now
      );
    }
    if (isReachHold(receipt.record)) {
      await queueClaimReachRecheck(input.profileId, input.spotifyArtistId);
    } else if (receipt.record.status === 'pending_verification') {
      // Filing is idempotent; a retry can recover a failed card after payment.
      await fileClaimVerificationCard({
        profileId: input.profileId,
        handle: receipt.handle,
        record: receipt.record,
        requesterEmail: await readRequesterEmail(input.profileId),
      });
    }
    return receipt.record;
  }

  const record: ClaimVerificationRecord = isUnknownClaimReach(input.reach)
    ? buildReachHold({
        spotifyArtistId: input.spotifyArtistId,
        artistName: input.artistName,
        paid: input.paid,
        proofOnly: input.proofOnly,
        proofCode: input.proofOnly ? generateProofCode() : undefined,
        acquisitionId: input.acquisitionId,
        now,
      })
    : {
        ...buildClaimVerificationRequest({
          spotifyArtistId: input.spotifyArtistId,
          artistName: input.artistName,
          reach: input.reach,
          paid: input.paid,
          proofOnly: input.proofOnly,
          proofCode: input.proofOnly ? generateProofCode() : undefined,
          now,
        }),
        acquisitionId: input.acquisitionId ?? null,
      };
  await db
    .update(creatorProfiles)
    .set({
      settings: withClaimVerification(row.settings, record),
      updatedAt: new Date(),
    })
    .where(eq(creatorProfiles.id, input.profileId));
  if (isReachHold(record)) {
    await queueClaimReachRecheck(input.profileId, input.spotifyArtistId);
    return record;
  }
  if (record.status === 'pending_verification') {
    await recordArtistOfferStage(
      input.acquisitionId,
      'pending-verification',
      now
    );
    await fileClaimVerificationCard({
      profileId: input.profileId,
      handle: row.handle,
      record,
      requesterEmail: await readRequesterEmail(input.profileId),
    });
  }
  return record;
}

/**
 * Stripe checkout records payment on awaiting requests and unpaid reach holds
 * on the paying user's profiles. Reach holds remain held without review cards;
 * the funnel records `pending-verification` once. Retries preserve payment.
 *
 * The status write is part of the paid outcome and throws on failure so
 * Stripe retries; the stage record is measurement only.
 */
export async function markClaimVerificationsPaid(input: {
  readonly appUserId: string;
  readonly paidAt: Date;
  readonly acquisitionId: string | null | undefined;
  readonly subscriptionId?: string;
}): Promise<number> {
  const rows = await db
    .select({
      id: creatorProfiles.id,
      handle: creatorProfiles.usernameNormalized,
      settings: creatorProfiles.settings,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.userId, input.appUserId));

  let transitioned = 0;
  for (const row of rows) {
    const current = readClaimVerification(row.settings);
    if (!current) continue;
    const receipt = await persistClaimChange({
      profileId: row.id,
      expected: current,
      expectedUserId: input.appUserId,
      change: record =>
        markClaimVerificationPaid(
          record,
          input.paidAt,
          input.acquisitionId,
          input.subscriptionId
        ),
    });
    if (!receipt) continue;
    const { record: pending } = receipt;
    if (receipt.transitioned) {
      transitioned += 1;
      logger.info('Claim verification pending after payment', {
        profileId: row.id,
        spotifyArtistId: pending.spotifyArtistId,
        reach: pending.reach.value,
      });
    }
    // File (or, on a webhook retry, replay) the review card in Tim's queue.
    if (pending?.status === 'pending_verification' && !isReachHold(pending)) {
      await fileClaimVerificationCard({
        profileId: row.id,
        handle: receipt.handle,
        record: pending,
        requesterEmail: await readRequesterEmail(row.id),
      });
    }
  }

  if (transitioned > 0) {
    await recordArtistOfferStage(
      input.acquisitionId,
      'pending-verification',
      input.paidAt
    );
  }
  return transitioned;
}

/**
 * A refund or dispute on the payment behind an undecided claim: the review card
 * must stop promising a refund. Throws on failure so Stripe retries.
 */
export async function markClaimPaymentsReversed(input: {
  /** Unset when billing could not name the user; there is no claim to update. */
  readonly appUserId: string | undefined;
  readonly subscriptionId: string;
  readonly reversedAt: Date;
}): Promise<void> {
  const { appUserId } = input;
  if (!appUserId) return;
  const rows = await db
    .select({ id: creatorProfiles.id, settings: creatorProfiles.settings })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.userId, appUserId));
  for (const row of rows) {
    const current = readClaimVerification(row.settings);
    if (current?.status !== 'pending_verification') continue;
    const receipt = await persistClaimChange({
      profileId: row.id,
      expected: current,
      expectedUserId: appUserId,
      change: record =>
        markClaimPaymentReversed(
          record,
          input.subscriptionId,
          input.reversedAt
        ),
    });
    // Also on a retry, when the record already says reversed.
    if (
      receipt?.record.paymentReversedAt === undefined ||
      receipt.record.status !== 'pending_verification' ||
      isReachHold(receipt.record)
    ) {
      continue;
    }
    await fileClaimVerificationCard({
      profileId: row.id,
      handle: receipt.handle,
      record: receipt.record,
      requesterEmail: await readRequesterEmail(row.id),
    });
  }
}
