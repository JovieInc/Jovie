'use server';

/**
 * Creator profile management server actions.
 *
 * This module provides server actions for updating and publishing
 * creator profile data, including display name, bio, avatar, and
 * public visibility settings.
 */

import { and, eq } from 'drizzle-orm';
import { unstable_noStore as noStore } from 'next/cache';
import { attachFirstTouchReceipt } from '@/lib/acquisition/activation-receipt';
import { appUserIdFilter } from '@/lib/auth/app-user-id';
import { getCachedAuth } from '@/lib/auth/cached';
import { currentProfileOwnerPredicate } from '@/lib/auth/profile-access';
import { withDbSession } from '@/lib/auth/session';
import { invalidateProfileCache } from '@/lib/cache/profile';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { type CreatorProfile, creatorProfiles } from '@/lib/db/schema/profiles';
import { captureError } from '@/lib/error-tracking';
import { publicationForEdit } from '@/lib/profile/publication-for-edit';
import { isContentClean } from '@/lib/validation/content-filter';

const EXPECTED_PROFILE_ACTION_ERRORS = new Set([
  'Unauthorized',
  'User not found',
  'Profile not found',
  'Profile not found or unauthorized',
]);

function isExpectedProfileActionError(error: unknown): boolean {
  return (
    error instanceof Error && EXPECTED_PROFILE_ACTION_ERRORS.has(error.message)
  );
}

/**
 * Updates a creator profile with the provided data.
 *
 * This server action updates the specified profile fields for a creator
 * profile owned by the current user. It validates ownership via the
 * user's database ID and invalidates the profile cache after the update.
 *
 * @param profileId - The ID of the creator profile to update
 * @param updates - Partial object containing fields to update
 * @returns The updated CreatorProfile object
 * @throws Error if the user is not authenticated, user not found, or profile not found/unauthorized
 */
export async function updateCreatorProfile(
  profileId: string,
  updates: Partial<{
    marketingOptOut: boolean;
    displayName: string;
    bio: string;
    avatarUrl: string;
    onboardingCompletedAt: Date | null;
    isPublic: boolean;
    username: string;
    usernameNormalized: string;
    // Add other updatable fields as needed
  }>
): Promise<CreatorProfile> {
  return applyCreatorProfileUpdate(profileId, updates, updates.isPublic);
}

async function applyCreatorProfileUpdate(
  profileId: string,
  updates: Parameters<typeof updateCreatorProfile>[1],
  requestedVisibility?: boolean
): Promise<CreatorProfile> {
  // Prevent caching of mutations
  noStore();

  try {
    const visibilityWrite = requestedVisibility !== undefined;
    const { userId, actorUserId } = await getCachedAuth(
      visibilityWrite ? { session: 'fresh' } : undefined
    );

    if (
      !userId ||
      (visibilityWrite &&
        (actorUserId || typeof requestedVisibility !== 'boolean'))
    ) {
      throw new Error('Unauthorized');
    }

    return await withDbSession(async appUserId => {
      // First get the user's database ID
      const [user] = await db
        .select({ id: users.id })
        .from(users)
        .where(appUserIdFilter(appUserId))
        .limit(1);

      if (!user) {
        throw new TypeError('User not found');
      }

      let visibility: { isPublic?: boolean } =
        requestedVisibility === false ? { isPublic: false } : {};
      if (requestedVisibility === true || updates.displayName) {
        const [current] = await db
          .select()
          .from(creatorProfiles)
          .where(
            and(
              eq(creatorProfiles.id, profileId),
              eq(creatorProfiles.userId, user.id)
            )
          )
          .limit(1);
        if (!current) throw new TypeError('Profile not found');
        visibility = {
          ...visibility,
          ...(await publicationForEdit({
            current,
            ownerRequest: true,
            displayName: updates.displayName,
            editOnly: requestedVisibility !== true,
          })),
        };
        if (requestedVisibility === true && visibility.isPublic === false)
          throw new Error('Profile publication requires verification');
      }
      // Update the creator profile
      const [updatedProfile] = await db
        .update(creatorProfiles)
        .set({
          marketingOptOut: updates.marketingOptOut,
          displayName: updates.displayName,
          bio: updates.bio,
          avatarUrl: updates.avatarUrl,
          onboardingCompletedAt: updates.onboardingCompletedAt,
          username: updates.username,
          usernameNormalized: updates.usernameNormalized,
          ...visibility,
          ownerPublicationChoice: requestedVisibility,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(creatorProfiles.id, profileId),
            eq(creatorProfiles.userId, user.id),
            visibilityWrite ? currentProfileOwnerPredicate(user.id) : undefined
          )
        )
        .returning();

      if (!updatedProfile) {
        throw new TypeError('Profile not found or unauthorized');
      }

      // Use centralized cache invalidation
      await invalidateProfileCache(
        updatedProfile.usernameNormalized,
        undefined,
        { privacyChanged: visibilityWrite || visibility.isPublic === false }
      );

      return updatedProfile;
    });
  } catch (error) {
    if (!isExpectedProfileActionError(error)) {
      await captureError('updateCreatorProfile failed', error, {
        route: 'dashboard/actions/creator-profile',
        profileId,
      });
    }
    throw error;
  }
}

/**
 * Form action for publishing basic creator profile information.
 *
 * This server action is designed to be used with HTML forms. It extracts
 * displayName and bio from FormData, validates the required fields, and
 * updates the profile to be public with onboarding marked as complete.
 *
 * @param formData - FormData containing profileId, displayName, and optional bio
 * @throws Error if profileId is missing or displayName is empty
 */
export async function publishProfileBasics(formData: FormData): Promise<void> {
  noStore();

  try {
    const profileId = formData.get('profileId');
    const displayNameRaw = formData.get('displayName');
    const bioRaw = formData.get('bio');

    if (!profileId || typeof profileId !== 'string') {
      throw new TypeError('Profile ID is required');
    }

    const displayName =
      typeof displayNameRaw === 'string' ? displayNameRaw.trim() : '';
    if (!displayName) {
      throw new TypeError('Display name is required');
    }
    if (!isContentClean(displayName)) {
      throw new TypeError('Display name contains language that is not allowed');
    }

    const bio =
      typeof bioRaw === 'string' && bioRaw.trim().length > 0
        ? bioRaw.trim()
        : undefined;

    // updateCreatorProfile already handles cache invalidation via invalidateProfileCache
    await applyCreatorProfileUpdate(
      profileId,
      {
        displayName,
        bio,
        onboardingCompletedAt: new Date(),
      },
      true
    );

    // Passive first-touch receipt (JOV-5036): idempotent, best-effort.
    const { userId } = await getCachedAuth();
    if (userId) {
      await attachFirstTouchReceipt(userId);
    }
  } catch (error) {
    // updateCreatorProfile already captures unexpected runtime errors.
    // Only capture validation errors thrown before that call.
    if (!isExpectedProfileActionError(error)) {
      await captureError('publishProfileBasics failed', error, {
        route: 'dashboard/actions/creator-profile',
      });
    }
    throw error;
  }
}

/**
 * Resolves the creator profile for the current user.
 * Shared helper for settings-style server actions.
 */
async function requireOwnProfile() {
  const { userId } = await getCachedAuth();
  if (!userId) {
    throw new Error('Unauthorized');
  }

  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(appUserIdFilter(userId))
    .limit(1);

  if (!user) {
    throw new TypeError('User not found');
  }

  const [profile] = await db
    .select({
      id: creatorProfiles.id,
      settings: creatorProfiles.settings,
      usernameNormalized: creatorProfiles.usernameNormalized,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.userId, user.id))
    .limit(1);

  if (!profile) {
    throw new TypeError('Profile not found');
  }

  return profile;
}

/**
 * Update the "allow profile photo downloads" setting for a creator profile.
 * Stored in the profile's settings JSONB field, mirroring the
 * allowArtworkDownloads pattern used for album art.
 */

/**
 * Generic helper to update a single boolean setting on the creator profile.
 */
async function updateProfileBooleanSetting(
  key: string,
  value: boolean,
  label: string
): Promise<void> {
  noStore();

  if (typeof value !== 'boolean') {
    throw new TypeError(`${label} must be a boolean`);
  }

  try {
    const profile = await requireOwnProfile();
    const currentSettings = (profile.settings ?? {}) as Record<string, unknown>;

    const [updated] = await db
      .update(creatorProfiles)
      .set({
        settings: {
          ...currentSettings,
          [key]: value,
        },
        updatedAt: new Date(),
      })
      .where(eq(creatorProfiles.id, profile.id))
      .returning({ id: creatorProfiles.id });

    if (!updated) {
      throw new Error('Profile update failed — profile not found');
    }

    if (profile.usernameNormalized) {
      await invalidateProfileCache(profile.usernameNormalized);
    }
  } catch (error) {
    if (!isExpectedProfileActionError(error)) {
      await captureError(`${label} failed`, error, {
        route: 'dashboard/actions/creator-profile',
      });
    }
    throw error;
  }
}

export async function updateAllowProfilePhotoDownloads(
  allowDownloads: boolean
): Promise<void> {
  return updateProfileBooleanSetting(
    'allowProfilePhotoDownloads',
    allowDownloads,
    'updateAllowProfilePhotoDownloads'
  );
}

/**
 * Update the "show old releases" setting for a creator profile.
 * When false (default), releases older than 90 days are hidden from the
 * public profile card. Setting to true keeps them visible.
 */
export async function updateShowOldReleases(
  showOldReleases: boolean
): Promise<void> {
  return updateProfileBooleanSetting(
    'showOldReleases',
    showOldReleases,
    'updateShowOldReleases'
  );
}
