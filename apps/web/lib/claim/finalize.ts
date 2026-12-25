import { resolveNewAccountClass } from '@/lib/accounts/internal-account';
import { readRequestAccountClassHeader } from '@/lib/accounts/request-account-class.server';
import { profilePublication } from '@/lib/profile/publication';
import 'server-only';

import { and, sql as drizzleSql, eq, isNull, ne, or } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import {
  creatorProfiles,
  profileOwnershipLog,
  userProfileClaims,
} from '@/lib/db/schema/profiles';
import {
  isReservedPublicProfileIdentity,
  isTokenBackedClaimFixture,
} from '@/lib/profile/public-profile-identity-policy';
import {
  isUnclaimedStructuredCreditProfile,
  markStructuredCreditProfileClaimed,
} from '@/lib/profile/unclaimed-artist-profile';
import { isPrivateLaunchFixture } from '@/lib/synthetic/private-launch-fixture.ts';

type ClaimOperationSource =
  | 'token_backed_onboarding'
  | 'direct_profile_reserve'
  | 'direct_profile_spotify_match'
  | 'agent_draft_handoff';

interface ClaimTargetProfile {
  readonly id: string;
  readonly userId: string | null;
  readonly usernameNormalized: string;
  readonly displayName: string | null;
  readonly settings: Record<string, unknown> | null;
  readonly isPublic: boolean | null;
  readonly spotifyId: string | null;
  readonly spotifyFollowers: number | null;
  readonly ownerPublicationChoice: boolean | null;
  readonly isClaimed: boolean | null;
  readonly claimedAt: Date | null;
  readonly onboardingCompletedAt: Date | null;
  readonly claimToken: string | null;
  readonly claimTokenExpiresAt: Date | null;
}

async function getClaimTargetProfile(
  tx: DbOrTransaction,
  creatorProfileId: string
): Promise<ClaimTargetProfile> {
  const [profile] = await tx
    .select({
      id: creatorProfiles.id,
      userId: creatorProfiles.userId,
      usernameNormalized: creatorProfiles.usernameNormalized,
      displayName: creatorProfiles.displayName,
      settings: creatorProfiles.settings,
      isPublic: creatorProfiles.isPublic,
      spotifyId: creatorProfiles.spotifyId,
      spotifyFollowers: creatorProfiles.spotifyFollowers,
      ownerPublicationChoice: creatorProfiles.ownerPublicationChoice,
      isClaimed: creatorProfiles.isClaimed,
      claimedAt: creatorProfiles.claimedAt,
      onboardingCompletedAt: creatorProfiles.onboardingCompletedAt,
      claimToken: creatorProfiles.claimToken,
      claimTokenExpiresAt: creatorProfiles.claimTokenExpiresAt,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, creatorProfileId))
    .for('update')
    .limit(1);

  if (
    !profile ||
    isPrivateLaunchFixture(
      profile,
      profile.settings?.isSyntheticTestProfile === true
    )
  ) {
    throw new Error('[CLAIM_NOT_FOUND] Profile not found');
  }

  return profile;
}

function assertGenerallyClaimableProfileIdentity(username: string): void {
  if (!isReservedPublicProfileIdentity(username)) return;

  throw new Error(
    '[PROFILE_CONFLICT] This synthetic profile identity cannot be claimed.'
  );
}

function assertTokenBackedClaimAuthorization(
  profile: ClaimTargetProfile,
  params: { source: ClaimOperationSource; claimTokenHash?: string | null },
  isCompletedOwnerRetry: boolean
): void {
  if (!isReservedPublicProfileIdentity(profile.usernameNormalized)) return;

  const tokenMatches =
    params.source === 'token_backed_onboarding' &&
    isTokenBackedClaimFixture(profile.usernameNormalized) &&
    Boolean(params.claimTokenHash) &&
    profile.claimToken === params.claimTokenHash &&
    profile.claimTokenExpiresAt !== null &&
    profile.claimTokenExpiresAt > new Date() &&
    ((!profile.isClaimed && !profile.userId) || isCompletedOwnerRetry);

  if (!tokenMatches) {
    throw new Error(
      '[PROFILE_CONFLICT] This synthetic profile identity cannot be claimed.'
    );
  }
}

/**
 * One claim decision per user at a time. ensureNoClaimedProfileConflict's
 * FOR UPDATE only locks rows that already exist, so under READ COMMITTED two
 * concurrent claims of two different profiles by one user both saw "no
 * claimed profile" and both committed. The key is shared with the chat
 * onboarding claim (lib/onboarding/claim-profile.ts), so every claim path
 * serializes on it. Lock order: Spotify identity, then this, then profile rows.
 * Modelled in scripts/formal/models/profile-claim.tla.ts.
 */
export async function lockUserProfileClaims(
  tx: DbOrTransaction,
  userId: string
): Promise<void> {
  await tx.execute(
    drizzleSql`SELECT pg_advisory_xact_lock(hashtext('jovie:onboarding-profile-owner'), hashtext(${userId}))`
  );
}

/**
 * Onboarding never moves a user's lifecycle status backwards: an active user
 * stays active and a banned or suspended user stays blocked (the same rule as
 * lib/waitlist/approval.ts preserveTerminalOrActive). Evaluated against the
 * row being updated, so a racing write cannot be overwritten with a stale read.
 */
function onboardingStatusSql(target: 'onboarding_incomplete' | 'active') {
  return target === 'active'
    ? drizzleSql`CASE WHEN ${users.userStatus} IN ('suspended', 'banned') THEN ${users.userStatus} ELSE 'active'::user_status_lifecycle END`
    : drizzleSql`CASE WHEN ${users.userStatus} IN ('active', 'suspended', 'banned') THEN ${users.userStatus} ELSE 'onboarding_incomplete'::user_status_lifecycle END`;
}

async function ensureNoClaimedProfileConflict(
  tx: DbOrTransaction,
  userId: string,
  creatorProfileId: string
): Promise<void> {
  const [existingClaim] = await tx
    .select({
      id: creatorProfiles.id,
      usernameNormalized: creatorProfiles.usernameNormalized,
    })
    .from(creatorProfiles)
    .where(
      and(
        eq(creatorProfiles.userId, userId),
        eq(creatorProfiles.isClaimed, true),
        ne(creatorProfiles.id, creatorProfileId)
      )
    )
    .for('update')
    .limit(1);

  if (existingClaim) {
    throw new Error(
      `[PROFILE_CONFLICT] You already own @${existingClaim.usernameNormalized}.`
    );
  }
}

async function releaseOtherReservedProfiles(
  tx: DbOrTransaction,
  userId: string,
  keepProfileId: string
): Promise<void> {
  await tx
    .update(creatorProfiles)
    .set({
      userId: null,
      onboardingCompletedAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(creatorProfiles.userId, userId),
        eq(creatorProfiles.isClaimed, false),
        ne(creatorProfiles.id, keepProfileId)
      )
    );
}

async function upsertUserActiveProfile(
  tx: DbOrTransaction,
  userId: string,
  profileId: string
): Promise<void> {
  await tx
    .update(users)
    .set({
      activeProfileId: profileId,
      userStatus: onboardingStatusSql('onboarding_incomplete'),
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));
}

export async function ensureOnboardingUserRow(
  tx: DbOrTransaction,
  params: {
    clerkUserId: string;
    userEmail: string | null;
  }
): Promise<{ id: string }> {
  const now = new Date();
  const [user] = await tx
    .insert(users)
    .values({
      clerkId: params.clerkUserId,
      email: params.userEmail,
      userStatus: 'onboarding_incomplete',
      updatedAt: now,
      accountClass: resolveNewAccountClass({
        email: params.userEmail,
        header: await readRequestAccountClassHeader(),
      }),
    })
    .onConflictDoUpdate({
      target: users.clerkId,
      set: {
        ...(params.userEmail ? { email: params.userEmail } : {}),
        userStatus: onboardingStatusSql('onboarding_incomplete'),
        updatedAt: now,
      },
    })
    .returning({ id: users.id });

  if (!user) {
    throw new Error('[DATABASE_ERROR] Failed to provision user row');
  }

  return user;
}

export async function reservePrebuiltProfileForUser(
  tx: DbOrTransaction,
  params: {
    userId: string;
    creatorProfileId: string;
    expectedUsername: string;
    displayName: string;
  }
): Promise<{ profileId: string; username: string; status: 'updated' }> {
  await lockUserProfileClaims(tx, params.userId);
  const profile = await getClaimTargetProfile(tx, params.creatorProfileId);
  const expectedUsername = params.expectedUsername.toLowerCase();

  if (profile.usernameNormalized !== expectedUsername) {
    throw new Error('[CLAIM_NOT_FOUND] Claim context is out of date');
  }
  assertGenerallyClaimableProfileIdentity(profile.usernameNormalized);

  await ensureNoClaimedProfileConflict(tx, params.userId, profile.id);

  if (profile.userId && profile.userId !== params.userId) {
    throw new Error('[PROFILE_CONFLICT] This profile is no longer available.');
  }

  if (profile.isClaimed && profile.userId !== params.userId) {
    throw new Error(
      '[PROFILE_CONFLICT] This profile has already been claimed.'
    );
  }

  await releaseOtherReservedProfiles(tx, params.userId, profile.id);

  const [updated] = await tx
    .update(creatorProfiles)
    .set({
      userId: params.userId,
      displayName: params.displayName,
      ...(await profilePublication({
        current: profile,
        userId: params.userId,
        tx,
      })),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(creatorProfiles.id, profile.id),
        eq(creatorProfiles.usernameNormalized, expectedUsername),
        or(
          isNull(creatorProfiles.userId),
          eq(creatorProfiles.userId, params.userId)
        )
      )
    )
    .returning({ id: creatorProfiles.id });

  if (!updated) {
    throw new Error('[PROFILE_CONFLICT] This profile is no longer available.');
  }

  await upsertUserActiveProfile(tx, params.userId, profile.id);

  return {
    profileId: profile.id,
    username: expectedUsername,
    status: 'updated',
  };
}

export async function claimPrebuiltProfileForUser(
  tx: DbOrTransaction,
  params: {
    userId: string;
    creatorProfileId: string;
    expectedUsername: string;
    displayName: string;
    source: ClaimOperationSource;
    claimTokenHash?: string | null;
    finalizeOnboarding?: boolean;
    /**
     * Defaults to true (existing callers publish on claim). Agent-draft claims
     * pass false: the owner publishes from the dashboard.
     */
    publish?: boolean;
  }
): Promise<{ profileId: string; username: string; status: 'updated' }> {
  await lockUserProfileClaims(tx, params.userId);
  const profile = await getClaimTargetProfile(tx, params.creatorProfileId);
  const expectedUsername = params.expectedUsername.toLowerCase();
  const now = new Date();

  if (profile.usernameNormalized !== expectedUsername) {
    throw new Error('[CLAIM_NOT_FOUND] Claim context is out of date');
  }
  // A receipt retry may resume the already committed fixture claim, but
  // still requires the same valid token and completed authenticated owner.
  const isCompletedOwnerRetry =
    isTokenBackedClaimFixture(profile.usernameNormalized) &&
    params.source === 'token_backed_onboarding' &&
    params.finalizeOnboarding === true &&
    profile.isClaimed === true &&
    profile.userId === params.userId &&
    profile.onboardingCompletedAt !== null;
  assertTokenBackedClaimAuthorization(profile, params, isCompletedOwnerRetry);

  // A signed cookie proves the original handoff, not that its bearer token
  // remains valid. Recheck revocation and expiry while this row is locked.
  if (
    params.source === 'token_backed_onboarding' &&
    (!params.claimTokenHash ||
      params.claimTokenHash !== profile.claimToken ||
      !profile.claimTokenExpiresAt ||
      profile.claimTokenExpiresAt <= now)
  ) {
    throw new Error(
      '[CLAIM_EXPIRED] Open the original claim link to try again.'
    );
  }

  await ensureNoClaimedProfileConflict(tx, params.userId, profile.id);

  if (isCompletedOwnerRetry) {
    return {
      profileId: profile.id,
      username: expectedUsername,
      status: 'updated',
    };
  }

  if (profile.userId && profile.userId !== params.userId) {
    throw new Error('[PROFILE_CONFLICT] This profile is no longer available.');
  }

  if (profile.isClaimed && profile.userId !== params.userId) {
    throw new Error(
      '[PROFILE_CONFLICT] This profile has already been claimed.'
    );
  }

  await releaseOtherReservedProfiles(tx, params.userId, profile.id);

  const claimSettings = isUnclaimedStructuredCreditProfile(profile.settings)
    ? markStructuredCreditProfileClaimed(
        (profile.settings ?? {}) as Record<string, unknown>,
        now
      )
    : null;

  const [updated] = await tx
    .update(creatorProfiles)
    .set({
      userId: params.userId,
      displayName: params.displayName,
      isClaimed: true,
      ...(params.publish === false
        ? {}
        : await profilePublication({
            current: profile,
            userId: params.userId,
            tx,
          })),
      claimedAt: profile.claimedAt ?? now,
      onboardingCompletedAt: params.finalizeOnboarding
        ? (profile.onboardingCompletedAt ?? now)
        : profile.onboardingCompletedAt,
      ...(claimSettings ? { settings: claimSettings } : {}),
      updatedAt: now,
    })
    .where(
      and(
        eq(creatorProfiles.id, profile.id),
        eq(creatorProfiles.usernameNormalized, expectedUsername),
        or(
          isNull(creatorProfiles.userId),
          eq(creatorProfiles.userId, params.userId)
        )
      )
    )
    .returning({ id: creatorProfiles.id });

  if (!updated) {
    throw new Error('[PROFILE_CONFLICT] This profile is no longer available.');
  }

  // The profile row (locked above) is the source of truth. A leftover owner
  // row from an earlier owner (e.g. a waitlist re-approval that unclaimed the
  // profile) must move to the new owner: switchActiveProfile trusts it.
  await tx
    .insert(userProfileClaims)
    .values({
      userId: params.userId,
      creatorProfileId: profile.id,
      role: 'owner',
      claimedAt: now,
    })
    .onConflictDoUpdate({
      target: [userProfileClaims.creatorProfileId, userProfileClaims.role],
      set: { userId: params.userId, claimedAt: now },
    });

  await tx.insert(profileOwnershipLog).values({
    creatorProfileId: profile.id,
    userId: params.userId,
    performedBy: params.userId,
    action: 'claimed',
    reason: params.source,
  });

  await tx
    .update(users)
    .set({
      activeProfileId: profile.id,
      userStatus: onboardingStatusSql(
        params.finalizeOnboarding ? 'active' : 'onboarding_incomplete'
      ),
      updatedAt: now,
    })
    .where(eq(users.id, params.userId));

  return {
    profileId: profile.id,
    username: expectedUsername,
    status: 'updated',
  };
}
