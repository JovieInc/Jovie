/**
 * Profile Database Operations
 *
 * Database operations for profile updates.
 */

import { and, sql as drizzleSql, eq, or } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import {
  currentProfileOwnerPredicate,
  getExactProfileAccess,
} from '@/lib/auth/profile-access';
import type { DbOrTransaction } from '@/lib/db';
import { db } from '@/lib/db';
import { getUserByClerkId } from '@/lib/db/queries/shared';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles, userProfileClaims } from '@/lib/db/schema/profiles';
import {
  mergeProfileTheme,
  type ProfileThemeRecord,
} from '@/lib/profile/profile-theme';
import { publicationForEdit } from '@/lib/profile/publication-for-edit';
import { NO_STORE_HEADERS } from './constants';

export interface UpdateProfileRecordsParams {
  tx: DbOrTransaction;
  appUserId: string;
  profileId: string;
  dbProfileUpdates: Record<string, unknown>;
  displayNameForUserUpdate: string | undefined;
  usernameUpdate: string | undefined;
  expectedVersion?: number;
  precomputedAvatarTheme: ProfileThemeRecord | undefined;
  avatarPreflightVersion?: number;
}

export interface UpdateProfileRecordsResult {
  updatedProfile: (typeof creatorProfiles)['$inferSelect'];
  oldUsernameNormalized: string | null;
}

export interface ProfileUpdatePreflight {
  avatarUrl: string | null;
  profileEditVersion: number;
}

function versionConflictResponse(
  currentVersion: number | undefined,
  expectedVersion: number
) {
  return NextResponse.json(
    {
      error: 'Conflict: Profile has been modified by another request',
      code: 'VERSION_CONFLICT',
      currentVersion,
      expectedVersion,
    },
    { status: 409, headers: NO_STORE_HEADERS }
  );
}

function profileNotFoundResponse() {
  return NextResponse.json(
    { error: 'Profile not found' },
    { status: 404, headers: NO_STORE_HEADERS }
  );
}

function writableProfileForUser(appUserId: string) {
  return or(
    eq(creatorProfiles.userId, appUserId),
    drizzleSql`EXISTS (
      SELECT 1
      FROM ${userProfileClaims} ownership_claim
      WHERE ownership_claim.creator_profile_id = ${creatorProfiles.id}
        AND ownership_claim.user_id = ${appUserId}
        AND ownership_claim.role IN ('owner', 'manager')
    )`
  );
}

export async function readWritableProfileUsername(
  tx: DbOrTransaction,
  appUserId: string,
  profileId: string
): Promise<string | null> {
  const access = await getExactProfileAccess(tx, appUserId, profileId);
  if (!access.ok) return null;

  const [profile] = await tx
    .select({
      usernameNormalized: creatorProfiles.usernameNormalized,
    })
    .from(creatorProfiles)
    .where(
      and(eq(creatorProfiles.id, profileId), writableProfileForUser(appUserId))
    )
    .limit(1);

  return profile?.usernameNormalized ?? null;
}

export async function getProfileUpdatePreflight(
  tx: DbOrTransaction,
  appUserId: string,
  profileId: string
): Promise<ProfileUpdatePreflight | NextResponse> {
  const access = await getExactProfileAccess(tx, appUserId, profileId);
  if (!access.ok) {
    return profileNotFoundResponse();
  }

  const [profile] = await tx
    .select({
      avatarUrl: creatorProfiles.avatarUrl,
      profileEditVersion: creatorProfiles.profileEditVersion,
    })
    .from(creatorProfiles)
    .where(
      and(eq(creatorProfiles.id, profileId), writableProfileForUser(appUserId))
    )
    .limit(1);
  if (!profile) {
    return NextResponse.json(
      { error: 'Profile not found' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  return {
    avatarUrl: profile.avatarUrl,
    profileEditVersion: profile.profileEditVersion ?? 1,
  };
}

export async function updateProfileRecords({
  tx,
  appUserId,
  profileId,
  dbProfileUpdates,
  displayNameForUserUpdate,
  usernameUpdate,
  expectedVersion,
  precomputedAvatarTheme,
  avatarPreflightVersion,
}: UpdateProfileRecordsParams): Promise<
  UpdateProfileRecordsResult | NextResponse
> {
  const access = await getExactProfileAccess(tx, appUserId, profileId);
  if (!access.ok) {
    return profileNotFoundResponse();
  }

  const [existingProfile] = await tx
    .select({
      id: creatorProfiles.id,
      usernameNormalized: creatorProfiles.usernameNormalized,
      userId: creatorProfiles.userId,
      spotifyId: creatorProfiles.spotifyId,
      spotifyFollowers: creatorProfiles.spotifyFollowers,
      displayName: creatorProfiles.displayName,
      creatorType: creatorProfiles.creatorType,
      isPublic: creatorProfiles.isPublic,
      settings: creatorProfiles.settings,
      ownerPublicationChoice: creatorProfiles.ownerPublicationChoice,
      theme: creatorProfiles.theme,
      avatarUrl: creatorProfiles.avatarUrl,
      profileEditVersion: creatorProfiles.profileEditVersion,
    })
    .from(creatorProfiles)
    .where(
      and(eq(creatorProfiles.id, profileId), writableProfileForUser(appUserId))
    )
    .limit(1);
  if (!existingProfile) {
    return NextResponse.json(
      { error: 'Profile not found' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const currentVersion = existingProfile.profileEditVersion ?? 1;
  if (
    dbProfileUpdates.isPublic === true &&
    existingProfile.ownerPublicationChoice === false &&
    access.ownerUserId !== appUserId
  )
    return NextResponse.json(
      { error: 'Only the owner can publish this private profile' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  const compareVersion = expectedVersion ?? currentVersion;
  if (
    (expectedVersion !== undefined && expectedVersion !== currentVersion) ||
    (avatarPreflightVersion !== undefined &&
      avatarPreflightVersion !== currentVersion)
  ) {
    return versionConflictResponse(
      currentVersion,
      expectedVersion ?? avatarPreflightVersion ?? compareVersion
    );
  }

  if (usernameUpdate && usernameUpdate !== existingProfile.usernameNormalized) {
    const [conflict] = await tx
      .select({ id: creatorProfiles.id })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.usernameNormalized, usernameUpdate))
      .limit(1);
    if (conflict && conflict.id !== profileId) {
      return NextResponse.json(
        { error: 'Handle already taken' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
  }

  const incomingSettings = dbProfileUpdates.settings;
  const mergedSettings =
    incomingSettings &&
    typeof incomingSettings === 'object' &&
    !Array.isArray(incomingSettings)
      ? {
          ...(existingProfile?.settings as Record<string, unknown> | null),
          ...(incomingSettings as Record<string, unknown>),
        }
      : undefined;

  const incomingTheme = dbProfileUpdates.theme;
  const mergedTheme =
    incomingTheme &&
    typeof incomingTheme === 'object' &&
    !Array.isArray(incomingTheme)
      ? mergeProfileTheme(
          existingProfile?.theme as Record<string, unknown> | null | undefined,
          incomingTheme as Record<string, unknown>
        )
      : undefined;

  const nextAvatarUrl =
    typeof dbProfileUpdates.avatarUrl === 'string' &&
    dbProfileUpdates.avatarUrl !== existingProfile?.avatarUrl
      ? dbProfileUpdates.avatarUrl
      : null;

  let finalTheme = mergedTheme;
  if (nextAvatarUrl !== null) {
    if (precomputedAvatarTheme === undefined) {
      throw new Error('Changed avatar requires a precomputed profile theme');
    }
    finalTheme = mergeProfileTheme(
      mergedTheme ??
        (existingProfile?.theme as Record<string, unknown> | null | undefined),
      precomputedAvatarTheme
    );
  }

  const { isPublic, ...fields } = dbProfileUpdates;
  const visibility = await publicationForEdit({
    current: existingProfile,
    tx,
    settings: mergedSettings,
    ownerRequest: access.ownerUserId === appUserId,
    displayName:
      typeof fields.displayName === 'string' ? fields.displayName : undefined,
    editOnly: isPublic !== true,
  });
  if (isPublic === true && visibility.isPublic === false) {
    return NextResponse.json(
      { error: 'Profile publication requires verification' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }
  const ownerChoice =
    access.ownerUserId === appUserId &&
    typeof dbProfileUpdates.isPublic === 'boolean'
      ? dbProfileUpdates.isPublic
      : undefined;
  const finalProfileUpdates = {
    ...fields,
    ...(isPublic === false ? { isPublic: false } : {}),
    ownerPublicationChoice: ownerChoice,
    ...(usernameUpdate
      ? { username: usernameUpdate, usernameNormalized: usernameUpdate }
      : {}),
    ...(mergedSettings === undefined ? {} : { settings: mergedSettings }),
    ...visibility,
    ...(finalTheme === undefined ? {} : { theme: finalTheme }),
  };

  const [updatedProfile] = await tx
    .update(creatorProfiles)
    .set({
      ...finalProfileUpdates,
      profileEditVersion: drizzleSql`${creatorProfiles.profileEditVersion} + 1`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(creatorProfiles.id, profileId),
        eq(creatorProfiles.profileEditVersion, compareVersion),
        ownerChoice !== undefined
          ? currentProfileOwnerPredicate(appUserId)
          : writableProfileForUser(appUserId)
      )
    )
    .returning();

  if (!updatedProfile) {
    if (existingProfile) {
      const [currentProfile] = await tx
        .select({ profileEditVersion: creatorProfiles.profileEditVersion })
        .from(creatorProfiles)
        .where(eq(creatorProfiles.id, profileId))
        .limit(1);
      return versionConflictResponse(
        currentProfile?.profileEditVersion,
        compareVersion
      );
    }
    return NextResponse.json(
      { error: 'Profile not found' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  if (displayNameForUserUpdate && access.ownerUserId) {
    await tx
      .update(users)
      .set({ name: displayNameForUserUpdate, updatedAt: new Date() })
      .where(eq(users.id, access.ownerUserId));
  }

  return {
    updatedProfile,
    oldUsernameNormalized: existingProfile?.usernameNormalized ?? null,
  };
}

export async function getProfileByClerkId(clerkUserId: string) {
  const user = await getUserByClerkId(db, clerkUserId);
  if (!user) {
    return null;
  }

  const [userProfile] = await db
    .select({
      profile: creatorProfiles,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.userId, user.id))
    .limit(1);

  return userProfile ?? null;
}
