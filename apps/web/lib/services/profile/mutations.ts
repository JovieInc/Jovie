/**
 * Profile Service Mutations
 *
 * Centralized profile update operations.
 */

import { and, sql as drizzleSql, eq, isNull, type SQL } from 'drizzle-orm';
import { invalidateProfileCache } from '@/lib/cache/profile';
import { type DbOrTransaction, db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { captureError, captureWarning } from '@/lib/error-tracking';
import { buildLeadBuildHold } from '@/lib/leads/lead-build-hold';
import { mergeProfileTheme } from '@/lib/profile/profile-theme';
import { buildThemeWithProfileAccent } from '@/lib/profile/profile-theme.server';
import { publicationForEdit } from '@/lib/profile/publication-for-edit';
import { getRedis } from '@/lib/redis';
import { logger } from '@/lib/utils/logger';
import type { ProfileData, ProfileUpdateData } from './types';

// Redis key prefix for view count batching
const VIEW_COUNT_KEY_PREFIX = 'profile:views:';
// Threshold of views to trigger a flush to the database
const VIEW_FLUSH_THRESHOLD = 10;
// TTL for view counts in Redis (1 hour) - ensures eventual consistency
const VIEW_COUNT_TTL_SECONDS = 3600;

async function applyProfileUpdate(
  whereClause: SQL,
  { isPublic, ...updates }: ProfileUpdateData,
  publish = isPublic === true
): Promise<ProfileData | null> {
  const [existingProfile] = await db
    .select({
      userId: creatorProfiles.userId,
      spotifyId: creatorProfiles.spotifyId,
      displayName: creatorProfiles.displayName,
      creatorType: creatorProfiles.creatorType,
      spotifyFollowers: creatorProfiles.spotifyFollowers,
      isPublic: creatorProfiles.isPublic,
      id: creatorProfiles.id,
      settings: creatorProfiles.settings,
      ownerPublicationChoice: creatorProfiles.ownerPublicationChoice,
      avatarUrl: creatorProfiles.avatarUrl,
      theme: creatorProfiles.theme,
      usernameNormalized: creatorProfiles.usernameNormalized,
    })
    .from(creatorProfiles)
    .where(whereClause)
    .limit(1);

  if (!existingProfile) return null;
  const visibility = {
    ...(isPublic === false ? { isPublic: false } : {}),
    ...(await publicationForEdit({
      current: existingProfile,
      displayName: updates.displayName,
      editOnly: !publish,
    })),
  };
  const mergedTheme =
    updates.theme &&
    typeof updates.theme === 'object' &&
    !Array.isArray(updates.theme)
      ? mergeProfileTheme(existingProfile?.theme, updates.theme)
      : undefined;
  const finalTheme =
    updates.avatarUrl && updates.avatarUrl !== existingProfile?.avatarUrl
      ? await buildThemeWithProfileAccent({
          existingTheme: mergedTheme ?? existingProfile?.theme,
          sourceUrl: updates.avatarUrl,
        })
      : mergedTheme;

  const [updated] = await db
    .update(creatorProfiles)
    .set({
      ...updates,
      ...visibility,
      ...(finalTheme === undefined ? {} : { theme: finalTheme }),
      updatedAt: new Date(),
    })
    .where(
      publish
        ? and(whereClause, eq(creatorProfiles.id, existingProfile.id))
        : whereClause
    )
    .returning();

  if (updated?.usernameNormalized) {
    await invalidateProfileCache(
      updated.usernameNormalized,
      existingProfile?.usernameNormalized
    );
  }

  return updated ?? null;
}

/**
 * Update a profile by ID.
 *
 * @param profileId - The profile ID to update
 * @param updates - The fields to update
 * @returns Updated profile or null if not found
 */
export async function updateProfileById(
  profileId: string,
  updates: ProfileUpdateData
): Promise<ProfileData | null> {
  return applyProfileUpdate(eq(creatorProfiles.id, profileId), updates);
}

/** Apply the lead hold inside the authorized ingestion transaction. */
export async function holdLeadBuiltProfileInTx(
  tx: DbOrTransaction,
  profileId: string
): Promise<boolean> {
  const [profile] = await tx
    .update(creatorProfiles)
    .set({
      isPublic: false,
      settings: drizzleSql`coalesce(${creatorProfiles.settings}, '{}'::jsonb) || ${JSON.stringify({ leadBuild: buildLeadBuildHold() })}::jsonb`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(creatorProfiles.id, profileId),
        isNull(creatorProfiles.userId),
        drizzleSql`coalesce(${creatorProfiles.isClaimed}, false) = false`,
        isNull(
          drizzleSql`${creatorProfiles.settings} #>> '{leadBuild,releasedAt}'`
        )
      )
    )
    .returning({ usernameNormalized: creatorProfiles.usernameNormalized });

  if (!profile) {
    const [existing] = await tx
      .select({ id: creatorProfiles.id })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, profileId))
      .limit(1);
    if (!existing) throw new Error('Lead-built profile not found');
    return false;
  }
  await invalidateProfileCache(profile.usernameNormalized);
  return true;
}

/**
 * Update a profile for the signed-in app user.
 *
 * The argument is `users.id` from the chat session, despite the historical
 * function name. Better Auth rows leave `clerk_id` null.
 *
 * @param appUserId - App `users.id`
 * @param updates - The fields to update
 * @returns Updated profile or null if not found
 */
export async function updateProfileByClerkId(
  appUserId: string,
  updates: ProfileUpdateData
): Promise<ProfileData | null> {
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, appUserId))
    .limit(1);

  if (!user) {
    throw new TypeError('User not found');
  }

  return applyProfileUpdate(eq(creatorProfiles.userId, user.id), updates);
}

/**
 * Increment profile view count with Redis batching.
 *
 * Uses Redis INCR for fast atomic counting, then flushes to the database
 * when threshold is reached. This reduces database writes by ~10x under load.
 *
 * Falls back to direct database write if Redis is unavailable.
 *
 * @param username - The username to increment views for
 */
export async function incrementProfileViews(username: string): Promise<void> {
  const normalizedUsername = username.toLowerCase();
  const redisKey = `${VIEW_COUNT_KEY_PREFIX}${normalizedUsername}`;
  const redis = getRedis();

  // If Redis is available, use batched counting
  if (redis) {
    try {
      // Atomically increment and get new count
      const newCount = await redis.incr(redisKey);

      // Set TTL on first increment (ensures eventual flush even if threshold not reached)
      if (newCount === 1) {
        await redis.expire(redisKey, VIEW_COUNT_TTL_SECONDS);
      }

      // Flush to database when threshold is reached
      if (newCount >= VIEW_FLUSH_THRESHOLD) {
        // Use GETSET for atomic read-and-reset to prevent race conditions
        // This ensures only one concurrent request gets the accumulated count
        const countToFlush = await redis.getset(redisKey, '0');

        // Only flush if we successfully got a count (another request may have won the race)
        if (countToFlush && Number(countToFlush) > 0) {
          const flushCount = Number(countToFlush);

          // Reset TTL after atomic swap
          await redis.expire(redisKey, VIEW_COUNT_TTL_SECONDS);

          // Flush accumulated views to database (fire-and-forget)
          flushViewsToDatabase(normalizedUsername, flushCount).catch(error => {
            captureError('Failed to flush views to database', error, {
              username: normalizedUsername,
              flushCount,
            });
            // Put the count back in Redis if DB flush failed
            redis?.incrby(redisKey, flushCount).catch(() => {});
          });
        }
      }

      return;
    } catch (error) {
      captureWarning(
        'Redis view increment failed, falling back to direct DB',
        error,
        {
          username: normalizedUsername,
        }
      );
      // Fall through to direct DB write
    }
  }

  // Fallback: Direct database write (original behavior)
  await incrementViewsDirectly(normalizedUsername);
}

/**
 * Flush accumulated view counts from Redis to the database.
 * Retries up to 3 times with exponential backoff for transient Neon failures.
 */
async function flushViewsToDatabase(
  normalizedUsername: string,
  count: number
): Promise<void> {
  const sanitizedCount = Number.isFinite(count)
    ? Math.max(1, Math.trunc(count))
    : 1;

  const maxRetries = 3;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await db
        .update(creatorProfiles)
        .set({
          profileViews: drizzleSql`coalesce(${creatorProfiles.profileViews}, 0) + ${sanitizedCount}`,
          updatedAt: new Date(),
        })
        .where(eq(creatorProfiles.usernameNormalized, normalizedUsername));

      return;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt < maxRetries) {
        await new Promise(resolve =>
          setTimeout(resolve, Math.pow(2, attempt) * 100)
        );
      }
    }
  }

  // JOV-2388: view counts are non-critical telemetry — log only, do not send to Sentry.
  // Neon connection failures under traffic spikes are transient; the next flush will succeed.
  logger.warn('[profile/mutations] profile view flush failed after retries', {
    username: normalizedUsername,
    count: sanitizedCount,
    maxRetries,
    error: lastError?.message,
  });
}

/**
 * Direct database view increment with retry logic.
 * Used as fallback when Redis is unavailable.
 */
async function incrementViewsDirectly(
  normalizedUsername: string,
  maxRetries = 3
): Promise<void> {
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await db
        .update(creatorProfiles)
        .set({
          profileViews: drizzleSql`coalesce(${creatorProfiles.profileViews}, 0) + 1`,
          updatedAt: new Date(),
        })
        .where(eq(creatorProfiles.usernameNormalized, normalizedUsername));

      return;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      // Retry logging - lastError is captured on final failure below

      if (attempt < maxRetries) {
        await new Promise(resolve =>
          setTimeout(resolve, Math.pow(2, attempt) * 100)
        );
      }
    }
  }

  // JOV-2388: view counts are non-critical telemetry — log only, do not send to Sentry.
  // Neon connection failures under traffic spikes are transient; Redis batching reduces
  // direct-DB path frequency. A failed increment is acceptable data loss.
  logger.warn(
    '[profile/mutations] profile view increment failed after retries',
    {
      username: normalizedUsername,
      maxRetries,
      error: lastError?.message,
    }
  );
}

/**
 * Flush all pending view counts from Redis to the database.
 * Call this from a scheduled job (e.g., cron) to ensure eventual consistency.
 */
export async function flushAllPendingViews(): Promise<number> {
  const redis = getRedis();
  if (!redis) {
    captureWarning('Redis not available for view flush');
    return 0;
  }

  let flushedCount = 0;

  try {
    // Scan for all view count keys
    const keys: string[] = [];
    let cursor: string | number = 0;

    do {
      const result: [string | number, string[]] = await redis.scan(cursor, {
        match: `${VIEW_COUNT_KEY_PREFIX}*`,
        count: 100,
      });
      cursor = result[0];
      keys.push(...result[1]);
    } while (cursor !== 0 && cursor !== '0');

    // Flush each profile's views
    for (const key of keys) {
      const count = await redis.getdel(key);
      if (count && Number(count) > 0) {
        const username = key.replace(VIEW_COUNT_KEY_PREFIX, '');
        await flushViewsToDatabase(username, Number(count));
        flushedCount++;
      }
    }

    // Successfully flushed views - no logging needed
  } catch (error) {
    captureError('Failed to flush pending views', error, { flushedCount });
  }

  return flushedCount;
}

/**
 * Publish a profile (set isPublic=true, mark onboarding complete).
 *
 * @param profileId - The profile ID
 * @param displayName - The display name to set
 * @param bio - Optional bio
 * @returns Updated profile or null
 */
export async function publishProfile(
  profileId: string,
  displayName: string,
  bio?: string
): Promise<ProfileData | null> {
  return applyProfileUpdate(
    eq(creatorProfiles.id, profileId),
    {
      displayName,
      bio,
      onboardingCompletedAt: new Date(),
    },
    true
  );
}
