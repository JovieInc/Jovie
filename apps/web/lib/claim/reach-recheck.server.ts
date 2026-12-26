import 'server-only';

// Recheck the publication decision, never attach a Spotify identity. A
// pre-policy private account needs owner consent even after reach resolves.
import { and, sql as drizzleSql, eq, gte } from 'drizzle-orm';
import { z } from 'zod';
import { type DbOrTransaction, db } from '@/lib/db';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  IngestionRetryLaterError,
  noOpenRetryJob,
  RETRY_SWEEP_BATCH,
  RETRY_SWEEP_WINDOW_MS,
} from '@/lib/ingestion/jobs/open-retry-job';
import { reportSafely } from '@/lib/onboarding/spotify-import-retry';
import { profilePublication } from '@/lib/profile/publication';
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
  signupMatch,
  withoutReachHold,
} from './reach-hold';
import { enqueueClaimReachRecheck } from './reach-recheck-queue.server';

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
};

type ClaimReachRecheckOutcome = 'skipped' | 'verification' | 'resolved';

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
      ownerPublicationChoice: creatorProfiles.ownerPublicationChoice,
      isPublic: creatorProfiles.isPublic,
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
    'decisionLease' in hold ||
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
      const { profile: locked } = current;
      const match = signupMatch(locked.settings);
      const signup =
        match?.id === record.spotifyArtistId &&
        locked.isClaimed &&
        locked.userId &&
        !locked.spotifyId;
      const settings = withClaimVerification(locked.settings, record);
      if (signup) {
        settings.signupMatch = { id: record.spotifyArtistId, followers };
        if (!verification) {
          delete settings.claimVerification;
          if (record.paidAt || record.proofSentAt)
            settings.previousReachHold = record;
        }
      }
      await tx
        .update(creatorProfiles)
        .set({
          settings,
          ...(signup
            ? {
                spotifyFollowers: followers,
                ...(await profilePublication({
                  current: locked,
                  settings,
                  tx,
                })),
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(creatorProfiles.id, profile.id));
      return { record, handle: locked.handle, signup };
    },
    { actorId: 'claim-reach-recheck', system: true, retry: 'never' }
  );
  if (!applied) return false;
  const { record, handle } = applied;
  if (applied.signup) {
    const { invalidateProfileCache } = await import('@/lib/cache/profile');
    await invalidateProfileCache(handle, null, { privacyChanged: true });
  }
  if (!verification || record.status !== 'pending_verification') return true;
  const review = await import('./claim-verification-review.server');
  await review.fileClaimVerificationCard({
    profileId: profile.id,
    handle,
    record,
  });
  return true;
}

/** Only a verified claim can acquire the identity. */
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
      ownerPublicationChoice: creatorProfiles.ownerPublicationChoice,
      isPublic: creatorProfiles.isPublic,
      settings: creatorProfiles.settings,
      spotifyId: creatorProfiles.spotifyId,
      isClaimed: creatorProfiles.isClaimed,
      userId: creatorProfiles.userId,
    })
    .from(creatorProfiles)

    .where(eq(creatorProfiles.id, payload.creatorProfileId))
    .limit(1);
  const hold = profile ? readClaimVerification(profile.settings) : null;
  // Decided, withdrawn or replaced since it was held: nothing to finish.
  if (
    !profile ||
    !hold ||
    'decisionLease' in hold ||
    !isReachHold(hold) ||
    hold.spotifyArtistId !== payload.spotifyArtistId
  ) {
    return result('skipped');
  }

  const { followers } = await lookupArtistReach(hold.spotifyArtistId);
  if (followers == null || !Number.isSafeInteger(followers) || followers < 0) {
    throw new ClaimReachStillUnknownError(
      `Spotify still cannot confirm reach for held claim ${profile.id}`
    );
  }

  const high = requiresClaimVerification(followers);
  if (!(await storeRequest(profile, followers, high))) return result('skipped');
  return result(high ? 'verification' : 'resolved');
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
