import { and, sql as drizzleSql, eq, ne } from 'drizzle-orm';
import { invalidateProxyUserStateCache } from '@/lib/auth/proxy-state';
import {
  buildClaimVerificationRequest,
  type ClaimVerificationRecord,
  readClaimVerification,
  withClaimVerification,
} from '@/lib/claim/claim-verification';
import { generateProofCode } from '@/lib/claim/proof-code';
import type { DbOrTransaction } from '@/lib/db';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { waitlistEntries } from '@/lib/db/schema/waitlist';
import { insertWaitlistAuditLog } from '@/lib/waitlist/audit';
import type { buildEntryValues } from '@/lib/waitlist/entry-values';
import type { QualificationDecision } from '@/lib/waitlist/qualification';
import {
  isWaitlistApprovedStatus,
  isWaitlistPendingStatus,
} from '@/lib/waitlist/state-machine';
import { isStatusUpgrade } from '@/lib/waitlist/status-precedence';

export type WaitlistApprovalResult =
  | { outcome: 'not_found' }
  | { outcome: 'already_processed'; status: string }
  | { outcome: 'no_user' }
  | {
      outcome: 'approved';
      entryId: string;
      profileId: string | null;
      email: string;
      fullName: string | null;
      userId: string;
      clerkId: string | null;
      /** A held profile was marked proof-only; the operator card is filed after commit. */
      proofRequest?: {
        readonly profileId: string;
        readonly handle: string;
        readonly record: ClaimVerificationRecord;
      };
    };

export type WaitlistDisapprovalResult =
  | { outcome: 'not_found' }
  | { outcome: 'already_new' }
  | { outcome: 'terminal'; status: string }
  | {
      outcome: 'disapproved';
      userId: string | null;
      clerkId: string | null;
    };

export async function approveWaitlistEntryInTx(
  tx: DbOrTransaction,
  entryId: string,
  options: {
    actorUserId?: string | null;
    actorType?: 'system' | 'admin' | 'job';
    reason?: string | null;
    targetStatus?: 'approved' | 'invited';
  } = {}
): Promise<WaitlistApprovalResult> {
  const now = new Date();

  const [entry] = await tx
    .select({
      id: waitlistEntries.id,
      email: waitlistEntries.email,
      fullName: waitlistEntries.fullName,
      status: waitlistEntries.status,
    })
    .from(waitlistEntries)
    .where(eq(waitlistEntries.id, entryId))
    .for('update')
    .limit(1);

  if (!entry) return { outcome: 'not_found' };

  if (entry.status === 'signed_up') {
    return { outcome: 'already_processed', status: entry.status };
  }

  const [user] = await tx
    .select({
      id: users.id,
      clerkId: users.clerkId,
      userStatus: users.userStatus,
      activeProfileId: users.activeProfileId,
    })
    .from(users)
    .where(
      drizzleSql`lower(trim(${users.email})) = lower(trim(${entry.email}))`
    )
    .limit(1);

  if (!user) {
    return { outcome: 'no_user' };
  }

  if (isWaitlistApprovedStatus(entry.status)) {
    return {
      outcome: 'approved',
      entryId: entry.id,
      profileId: null,
      email: entry.email,
      fullName: entry.fullName,
      userId: user.id,
      clerkId: user.clerkId,
    };
  }

  if (entry.status !== 'expired' && !isWaitlistPendingStatus(entry.status)) {
    return { outcome: 'already_processed', status: entry.status };
  }

  const [profile] = await tx
    .select({
      id: creatorProfiles.id,
      handle: creatorProfiles.usernameNormalized,
      settings: creatorProfiles.settings,
      spotifyId: creatorProfiles.spotifyId,
      displayName: creatorProfiles.displayName,
      followers: creatorProfiles.spotifyFollowers,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.waitlistEntryId, entry.id))
    .limit(1);

  let proofRequest:
    | {
        profileId: string;
        handle: string;
        record: ClaimVerificationRecord;
      }
    | undefined;

  if (profile) {
    const [existingClaimedProfile] = await tx
      .select({ id: creatorProfiles.id })
      .from(creatorProfiles)
      .where(
        and(
          eq(creatorProfiles.userId, user.id),
          eq(creatorProfiles.isClaimed, true),
          ne(creatorProfiles.id, profile.id)
        )
      )
      .for('update')
      .limit(1);

    if (existingClaimedProfile) {
      await tx
        .update(creatorProfiles)
        .set({
          userId: null,
          isClaimed: false,
          onboardingCompletedAt: null,
          updatedAt: now,
        })
        .where(eq(creatorProfiles.id, existingClaimedProfile.id));
    }

    await tx
      .update(creatorProfiles)
      .set({
        userId: user.id,
        isClaimed: true,
        isPublic: false,
        claimedAt: now,
        updatedAt: now,
      })
      .where(eq(creatorProfiles.id, profile.id));

    // One rule for everyone: only an admin approval is operator proof. Any
    // other approval (the auto-accept drain, the golden path, a job) leaves the
    // held profile private until ownership is proven. The record is what the
    // database trigger keys on, so no later writer can publish it.
    if (
      (options.actorType ?? 'system') !== 'admin' &&
      profile.spotifyId &&
      !readClaimVerification(profile.settings)
    ) {
      proofRequest = {
        profileId: profile.id,
        handle: profile.handle,
        record: buildClaimVerificationRequest({
          spotifyArtistId: profile.spotifyId,
          artistName: profile.displayName,
          reach: profile.followers ?? 0,
          paid: false,
          proofOnly: true,
          proofCode: generateProofCode(),
          now,
        }),
      };
      await tx
        .update(creatorProfiles)
        .set({
          settings: withClaimVerification(
            profile.settings,
            proofRequest.record
          ),
        })
        .where(eq(creatorProfiles.id, profile.id));
    }
  }

  const targetStatus = options.targetStatus ?? 'invited';

  await tx
    .update(waitlistEntries)
    .set({
      status: targetStatus,
      approvedAt: now,
      invitedAt: targetStatus === 'invited' ? now : null,
      expiredAt: null,
      inviteTokenRedeemedAt: null,
      adminActorId: options.actorUserId ?? null,
      statusReason: options.reason ?? 'approved',
      updatedAt: now,
    })
    .where(eq(waitlistEntries.id, entry.id));

  await insertWaitlistAuditLog(tx, {
    waitlistEntryId: entry.id,
    fromStatus: entry.status,
    toStatus: targetStatus,
    actorUserId: options.actorUserId ?? null,
    actorType: options.actorType ?? 'system',
    reason: options.reason ?? 'approved',
  });

  const nextUserStatus = isStatusUpgrade(user.userStatus, 'waitlist_approved')
    ? 'waitlist_approved'
    : user.userStatus;

  await tx
    .update(users)
    .set({
      userStatus: nextUserStatus,
      waitlistEntryId: entry.id,
      activeProfileId: profile?.id ?? user.activeProfileId ?? null,
      updatedAt: now,
    })
    .where(eq(users.id, user.id));

  return {
    outcome: 'approved',
    entryId: entry.id,
    profileId: profile?.id ?? null,
    email: entry.email,
    fullName: entry.fullName,
    userId: user.id,
    clerkId: user.clerkId,
    ...(proofRequest ? { proofRequest } : {}),
  };
}

/**
 * A verified payment approves the buyer's own pending entry. The held profile
 * stays untouched and the audit row is a system one, so paying never counts as
 * proof of identity. The caller moves the user row in the same transaction.
 */
export async function approvePaidWaitlistEntryInTx(
  tx: DbOrTransaction,
  entryId: string,
  now: Date
): Promise<void> {
  const [entry] = await tx
    .select({ status: waitlistEntries.status })
    .from(waitlistEntries)
    .where(eq(waitlistEntries.id, entryId))
    .for('update')
    .limit(1);
  if (!entry || !isWaitlistPendingStatus(entry.status)) return;
  await tx
    .update(waitlistEntries)
    .set({
      status: 'approved',
      approvedAt: now,
      statusReason: 'paid_subscription',
      updatedAt: now,
    })
    .where(eq(waitlistEntries.id, entryId));
  await insertWaitlistAuditLog(tx, {
    waitlistEntryId: entryId,
    fromStatus: entry.status,
    toStatus: 'approved',
    reason: 'paid_subscription',
  });
}

/**
 * Records why an artist our own checks held was admitted on return, with the
 * details they just gave. Runs in the transaction that approved the entry.
 */
export async function saveReturningAdmissionInTx(
  tx: DbOrTransaction,
  entryId: string,
  entryValues: ReturnType<typeof buildEntryValues>,
  qualification: QualificationDecision
): Promise<void> {
  await tx
    .update(waitlistEntries)
    .set({
      ...entryValues,
      status: 'approved',
      statusReason: qualification.reasonCode,
      qualificationResult: { ...qualification },
      qualifiedAt: new Date(),
    })
    .where(eq(waitlistEntries.id, entryId));
}

/**
 * Records the acquisition journey on a waitlist entry's qualification inputs.
 * First write wins, so a later submit never rewrites the journey. The cookie
 * id is client-supplied, so it is stamped only when the journey is not
 * revoked and is unlinked or already linked to the joining user. Returns
 * whether the journey is eligible (caller records funnel stages only then).
 */
export async function stampWaitlistAcquisitionId(
  entryId: string,
  acquisitionId: string,
  appUserId: string
): Promise<boolean> {
  const result = await db.execute<{ eligible: boolean }>(drizzleSql`
    WITH eligible AS (
      SELECT 1 FROM acquisition_journeys
      WHERE id = ${acquisitionId}::uuid
        AND consent_revoked_at IS NULL
        AND (user_id IS NULL OR user_id = ${appUserId}::uuid)
    ),
    stamped AS (
      UPDATE waitlist_entries
      SET qualification_inputs =
        COALESCE(qualification_inputs, '{}'::jsonb)
        || jsonb_build_object('acquisitionId', ${acquisitionId}::text)
      WHERE id = ${entryId}::uuid
        AND EXISTS (SELECT 1 FROM eligible)
        AND NOT (COALESCE(qualification_inputs, '{}'::jsonb) ? 'acquisitionId')
      RETURNING 1
    )
    SELECT EXISTS (SELECT 1 FROM eligible) AS eligible
  `);
  return result.rows[0]?.eligible === true;
}

async function invalidateProxyCacheForUser(
  userId: string | null,
  clerkId: string | null
) {
  const keys = new Set(
    [userId, clerkId].filter((key): key is string => Boolean(key))
  );
  await Promise.all(
    Array.from(keys, key => invalidateProxyUserStateCache(key))
  );
}

export async function finalizeWaitlistApproval(result: WaitlistApprovalResult) {
  if (result.outcome === 'approved') {
    await invalidateProxyCacheForUser(result.userId, result.clerkId);
  }
  if (result.outcome === 'approved' && result.proofRequest) {
    // After commit and lazy: the review module pulls in billing and the Ovie
    // inbox. A card that fails to file is retried by the proof check.
    try {
      const review = await import(
        '@/lib/claim/claim-verification-review.server'
      );
      await review.fileClaimVerificationCard(result.proofRequest);
    } catch {
      // The record is already durable; the artist-facing flow still works.
    }
  }
}

export async function disapproveWaitlistEntryInTx(
  tx: DbOrTransaction,
  entryId: string
): Promise<WaitlistDisapprovalResult> {
  const now = new Date();

  const [entry] = await tx
    .select({
      id: waitlistEntries.id,
      email: waitlistEntries.email,
      status: waitlistEntries.status,
    })
    .from(waitlistEntries)
    .where(eq(waitlistEntries.id, entryId))
    .for('update')
    .limit(1);

  if (!entry) return { outcome: 'not_found' };
  if (entry.status === 'signed_up' || entry.status === 'claimed') {
    return { outcome: 'terminal', status: entry.status };
  }
  if (entry.status === 'new' || entry.status === 'waitlisted') {
    return { outcome: 'already_new' };
  }

  const [user] = await tx
    .select({
      id: users.id,
      clerkId: users.clerkId,
      userStatus: users.userStatus,
    })
    .from(users)
    .where(
      drizzleSql`lower(trim(${users.email})) = lower(trim(${entry.email}))`
    )
    .limit(1);

  const [profile] = await tx
    .select({ id: creatorProfiles.id })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.waitlistEntryId, entry.id))
    .limit(1);

  const preserveTerminalOrActive = Boolean(
    user &&
      (user.userStatus === 'active' ||
        user.userStatus === 'suspended' ||
        user.userStatus === 'banned')
  );

  if (profile && !preserveTerminalOrActive) {
    await tx
      .update(creatorProfiles)
      .set({
        userId: null,
        isClaimed: false,
        isPublic: false,
        onboardingCompletedAt: null,
        updatedAt: now,
      })
      .where(eq(creatorProfiles.id, profile.id));
  }

  await tx
    .update(waitlistEntries)
    .set({
      status: 'waitlisted',
      statusReason: 'approval_removed',
      waitlistedAt: now,
      inviteTokenHash: null,
      inviteTokenExpiresAt: null,
      inviteTokenRedeemedAt: null,
      inviteEmailStatus: null,
      inviteEmailProviderMessageId: null,
      inviteEmailLastError: null,
      inviteEmailSentAt: null,
      updatedAt: now,
    })
    .where(eq(waitlistEntries.id, entry.id));

  await insertWaitlistAuditLog(tx, {
    waitlistEntryId: entry.id,
    fromStatus: entry.status,
    toStatus: 'waitlisted',
    actorType: 'admin',
    reason: 'approval_removed',
  });

  if (user) {
    await tx
      .update(users)
      .set({
        userStatus: preserveTerminalOrActive
          ? user.userStatus
          : 'waitlist_pending',
        activeProfileId:
          preserveTerminalOrActive || !profile ? undefined : null,
        updatedAt: now,
      })
      .where(eq(users.id, user.id));
  }

  return {
    outcome: 'disapproved',
    userId: user?.id ?? null,
    clerkId: user?.clerkId ?? null,
  };
}

export async function finalizeWaitlistDisapproval(
  result: WaitlistDisapprovalResult
) {
  if (result.outcome === 'disapproved') {
    await invalidateProxyCacheForUser(result.userId, result.clerkId);
  }
}
