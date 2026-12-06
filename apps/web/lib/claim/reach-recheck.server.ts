import 'server-only';

/**
 * Finishes claims held because Spotify could not confirm reach (JOV-16140).
 * See `reach-hold.ts` for why a claim is held. This module owns the hold's
 * retry job and the writes that end a hold:
 *
 * - Large artist (at or over the threshold): the hold becomes the ordinary
 *   verification request, as if Spotify had answered at claim time.
 * - Anyone else, on a claimed profile with no other holder of that Spotify
 *   identity: the identity is linked exactly like the self-serve connect step
 *   (identity lock, private-until-proven claim proof, catalog import).
 * - Anything less certain (unclaimed profile, the identity taken meanwhile):
 *   the hold becomes a request for an operator to decide. It never links.
 *
 * While Spotify still fails the job throws `ClaimReachStillUnknownError`, which
 * backs off like a rate limit; the queue drain's sweep re-queues holds that
 * outlast the job's attempts, for up to a week.
 */

import { and, sql as drizzleSql, eq, gte } from 'drizzle-orm';
import { z } from 'zod';
import { effectiveIsAdmin } from '@/lib/admin/effective-admin';
import { type DbOrTransaction, db } from '@/lib/db';
import { isUniqueViolation } from '@/lib/db/errors';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  IngestionRetryLaterError,
  noOpenRetryJob,
  RETRY_SWEEP_BATCH,
  RETRY_SWEEP_WINDOW_MS,
} from '@/lib/ingestion/jobs/open-retry-job';
import {
  enqueueSpotifyImportRetry,
  markSpotifyImportFailed,
  reportSafely,
} from '@/lib/onboarding/spotify-import-retry';
import {
  assertSpotifyProfileIdentityAvailable,
  lockSpotifyProfileIdentity,
  SpotifyProfileIdentityConflictError,
} from '@/lib/profile/spotify-profile-identity';
import {
  CLAIM_VERIFICATION_SETTINGS_KEY,
  type ClaimVerificationRecord,
  readClaimVerification,
  requiresClaimVerification,
  withClaimVerification,
} from './claim-verification';
import { lookupArtistReach } from './claim-verification.server';
import {
  CLAIM_REACH_RECHECK_JOB_TYPE,
  isReachHold,
  withoutReachHold,
} from './reach-hold';
import { enqueueClaimReachRecheck } from './reach-recheck-queue.server';
import { prepareSelfServeClaimProof } from './self-serve-claim-proof.server';

/** Thrown while Spotify still cannot confirm reach, so the job backs off. */
class ClaimReachStillUnknownError extends IngestionRetryLaterError {
  constructor(message: string) {
    super(message);
    this.name = 'ClaimReachStillUnknownError';
  }
}

const claimReachRecheckPayloadSchema = z.object({
  creatorProfileId: z.string().min(1),
  spotifyArtistId: z.string().min(1),
  dedupKey: z.string().optional(),
});

type HeldProfile = {
  readonly id: string;
  readonly handle: string;
  readonly settings: unknown;
  readonly spotifyId: string | null;
  readonly isClaimed: boolean | null;
  readonly userId: string | null;
  readonly isAdmin: boolean | null;
};

type ClaimReachRecheckOutcome =
  | 'skipped'
  | 'verification'
  | 'review'
  | 'linked';

/** The verification request the claim would have become at claim time. */
function toVerificationRequest(
  hold: ClaimVerificationRecord,
  followers: number
): ClaimVerificationRecord {
  return {
    ...withoutReachHold(hold),
    status:
      hold.paidAt !== null || hold.proofOnly
        ? 'pending_verification'
        : 'awaiting_payment',
    reach: { ...hold.reach, value: followers },
  };
}

/** The Spotify read is outside the transaction. Only the still-current claim may write. */
async function readCurrentHold(tx: DbOrTransaction, expected: HeldProfile) {
  const [profile] = await tx
    .select({
      id: creatorProfiles.id,
      handle: creatorProfiles.usernameNormalized,
      settings: creatorProfiles.settings,
      spotifyId: creatorProfiles.spotifyId,
      isClaimed: creatorProfiles.isClaimed,
      userId: creatorProfiles.userId,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, expected.id))
    .for('update')
    .limit(1);
  const hold = profile ? readClaimVerification(profile.settings) : null;
  const previous = readClaimVerification(expected.settings);
  if (
    !profile ||
    !hold ||
    !previous ||
    !isReachHold(hold) ||
    hold.spotifyArtistId !== previous?.spotifyArtistId ||
    hold.requestedAt !== previous.requestedAt ||
    profile.userId !== expected.userId ||
    profile.isClaimed !== expected.isClaimed ||
    profile.spotifyId !== expected.spotifyId
  )
    return null;
  return { profile, hold };
}

async function storeRequest(
  profile: HeldProfile,
  followers: number,
  verification: boolean
): Promise<boolean> {
  const applied = await runAtomicDbOperation(
    async tx => {
      const current = await readCurrentHold(tx, profile);
      if (!current) return null;
      const record = verification
        ? toVerificationRequest(current.hold, followers)
        : {
            ...withoutReachHold(current.hold),
            reach: { ...current.hold.reach, value: followers },
          };
      await tx
        .update(creatorProfiles)
        .set({
          settings: withClaimVerification(current.profile.settings, record),
          updatedAt: new Date(),
        })
        .where(eq(creatorProfiles.id, profile.id));
      return { record, handle: current.profile.handle };
    },
    { actorId: 'claim-reach-recheck', system: true, retry: 'never' }
  );
  if (!applied) return false;
  const { record, handle } = applied;
  if (record.status !== 'pending_verification') return true;
  const review = await import('./claim-verification-review.server');
  await review.fileClaimVerificationCard({
    profileId: profile.id,
    handle,
    record,
  });
  return true;
}

/** Same writes as the onboarding connect step's self-serve link. */
async function linkHeldArtist(
  profile: HeldProfile,
  hold: ClaimVerificationRecord,
  followers: number
): Promise<boolean> {
  const proof = await runAtomicDbOperation(
    async tx => {
      // Match the ordinary connect lock order: artist identity, then target row.
      await lockSpotifyProfileIdentity(tx, hold.spotifyArtistId);
      const current = await readCurrentHold(tx, profile);
      if (!current) return null;
      const [owner] = current.profile.userId
        ? await tx
            .select({ isAdmin: effectiveIsAdmin })
            .from(users)
            .where(eq(users.id, current.profile.userId))
            .limit(1)
        : [];
      const base = withClaimVerification(current.profile.settings, {
        ...withoutReachHold(current.hold),
        reach: { ...current.hold.reach, value: followers },
      });
      const prepared = prepareSelfServeClaimProof({
        profile: { ...current.profile, isAdmin: owner?.isAdmin ?? false },
        settings: base,
        spotifyArtistId: current.hold.spotifyArtistId,
        artistName: current.hold.artistName,
        directClaim: false,
        followers,
        source: 'claim_reach_recheck',
      });
      await assertSpotifyProfileIdentityAvailable(
        tx,
        current.hold.spotifyArtistId,
        profile.id
      );
      await tx
        .update(creatorProfiles)
        .set({
          spotifyId: hold.spotifyArtistId,
          spotifyUrl: `https://open.spotify.com/artist/${hold.spotifyArtistId}`,
          settings: prepared.apply({
            ...base,
            spotifyArtistName:
              current.hold.artistName ?? base.spotifyArtistName,
            spotifyImportStatus: 'importing',
            spotifyImportTotal: 0,
          }),
          updatedAt: new Date(),
        })
        .where(eq(creatorProfiles.id, profile.id));
      await prepared.recordCreated(tx);
      return prepared;
    },
    { actorId: 'claim-reach-recheck', system: true, retry: 'never' }
  );
  if (!proof) return false;
  proof.scheduleReview();
  try {
    await enqueueSpotifyImportRetry({
      creatorProfileId: profile.id,
      spotifyArtistId: hold.spotifyArtistId,
    });
  } catch (error) {
    // The link is committed. A failed status lets the import sweep retry it.
    await markSpotifyImportFailed(profile.id);
    await reportSafely('Failed to queue import after held claim link', error, {
      creatorProfileId: profile.id,
    });
  }
  return true;
}

function isIdentityTaken(error: unknown): boolean {
  return (
    error instanceof SpotifyProfileIdentityConflictError ||
    isUniqueViolation(error, 'creator_profiles_spotify_id_unique')
  );
}

/** The `claim_reach_recheck` ingestion job. Throws while Spotify still fails. */
export async function processClaimReachRecheckJob(
  rawPayload: unknown
): Promise<{
  readonly creatorProfileId: string;
  readonly outcome: ClaimReachRecheckOutcome;
}> {
  const payload = claimReachRecheckPayloadSchema.parse(rawPayload);
  const result = (outcome: ClaimReachRecheckOutcome) => ({
    creatorProfileId: payload.creatorProfileId,
    outcome,
  });
  const [profile] = await db
    .select({
      id: creatorProfiles.id,
      handle: creatorProfiles.usernameNormalized,
      settings: creatorProfiles.settings,
      spotifyId: creatorProfiles.spotifyId,
      isClaimed: creatorProfiles.isClaimed,
      userId: creatorProfiles.userId,
      isAdmin: effectiveIsAdmin,
    })
    .from(creatorProfiles)
    .leftJoin(users, eq(users.id, creatorProfiles.userId))
    .where(eq(creatorProfiles.id, payload.creatorProfileId))
    .limit(1);
  const hold = profile ? readClaimVerification(profile.settings) : null;
  // Decided, withdrawn or replaced since it was held: nothing to finish.
  if (
    !profile ||
    !hold ||
    !isReachHold(hold) ||
    hold.spotifyArtistId !== payload.spotifyArtistId
  ) {
    return result('skipped');
  }

  const { followers } = await lookupArtistReach(hold.spotifyArtistId);
  if (followers === null) {
    throw new ClaimReachStillUnknownError(
      `Spotify still cannot confirm reach for held claim ${profile.id}`
    );
  }

  if (requiresClaimVerification(followers)) {
    return result(
      (await storeRequest(profile, followers, true))
        ? 'verification'
        : 'skipped'
    );
  }
  if (
    profile.isClaimed !== true ||
    !profile.userId ||
    (profile.spotifyId !== null && profile.spotifyId !== hold.spotifyArtistId)
  ) {
    return result(
      (await storeRequest(profile, followers, false)) ? 'review' : 'skipped'
    );
  }
  try {
    if (!(await linkHeldArtist(profile, hold, followers)))
      return result('skipped');
  } catch (error) {
    if (!isIdentityTaken(error)) throw error;
    return result(
      (await storeRequest(profile, followers, false)) ? 'review' : 'skipped'
    );
  }
  return result('linked');
}

/**
 * Queue drain sweep: re-queue holds from the last week with no open recheck,
 * so a hold that outlasts a job's attempts still has a bounded successor.
 * Returns how many were queued; never throws.
 */
export async function requeueHeldClaimReach(
  now: Date = new Date()
): Promise<number> {
  try {
    const since = new Date(now.getTime() - RETRY_SWEEP_WINDOW_MS);
    const held = drizzleSql`${creatorProfiles.settings}->${CLAIM_VERIFICATION_SETTINGS_KEY}`;
    const candidates = await db
      .select({
        id: creatorProfiles.id,
        spotifyArtistId: drizzleSql<string | null>`${held}->>'spotifyArtistId'`,
      })
      .from(creatorProfiles)
      .where(
        and(
          drizzleSql`${held}->>'reachUnknown' = 'true'`,
          drizzleSql`${held}->>'status' = 'pending_verification'`,
          gte(creatorProfiles.updatedAt, since),
          noOpenRetryJob(
            CLAIM_REACH_RECHECK_JOB_TYPE,
            creatorProfiles.id,
            drizzleSql`${held}->>'spotifyArtistId'`
          )
        )
      )
      .limit(RETRY_SWEEP_BATCH);

    let queued = 0;
    for (const candidate of candidates) {
      if (!candidate.spotifyArtistId) continue;
      if (
        await enqueueClaimReachRecheck(candidate.id, candidate.spotifyArtistId)
      ) {
        queued += 1;
      }
    }
    return queued;
  } catch (error) {
    await reportSafely('Held claim reach sweep failed', error);
    return 0;
  }
}
