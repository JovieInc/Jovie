import 'server-only';

import { and, count, sql as drizzleSql, eq } from 'drizzle-orm';
import { readAuthorizedProfileViews } from '@/lib/analytics/authorized-read';
import { listEnforcedArtistRules } from '@/lib/artist-rules/store';
import { getExactProfileAccess } from '@/lib/auth/profile-access';
import { readAlertFans } from '@/lib/chat/alert-fans.server';
import { resolveHasMusicLinks } from '@/lib/chat/music-link-presence';
import { countVisibleReleaseListenLinks } from '@/lib/chat/release-listen-links';
import type { ArtistContext } from '@/lib/chat/types';
import { db } from '@/lib/db';
import { socialLinks } from '@/lib/db/schema/links';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { sqlAny } from '@/lib/db/sql-helpers';
import { fetchTippingStats } from '@/lib/mobile/chat/artist-context';
import { profileVisibility } from '@/lib/profile/profile-visibility';
import { DSP_PLATFORMS } from '@/lib/services/social-links/types';
import { logger } from '@/lib/utils/logger';

/**
 * Fetches artist context server-side from the database.
 * Validates that the authenticated user can manage the profile, and loads
 * the artist rules the chat enforces (never from the client).
 */
export async function fetchArtistContext(
  profileId: string,
  appUserId: string
): Promise<ArtistContext | null> {
  const access = await getExactProfileAccess(db, appUserId, profileId);
  if (!access.ok) {
    return null;
  }

  const [result] = await db
    .select({
      displayName: creatorProfiles.displayName,
      username: creatorProfiles.username,
      bio: creatorProfiles.bio,
      genres: creatorProfiles.genres,
      spotifyId: creatorProfiles.spotifyId,
      spotifyUrl: creatorProfiles.spotifyUrl,
      appleMusicUrl: creatorProfiles.appleMusicUrl,
      spotifyReleaseSyncedAt: creatorProfiles.spotifyReleaseSyncedAt,
      isPublic: creatorProfiles.isPublic,
      settings: creatorProfiles.settings,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, profileId))
    .limit(1);

  if (!result) {
    return null;
  }

  // Fetch link counts and tipping stats in parallel

  // Release listen links render on the public profile too.
  const releaseListenCount = countVisibleReleaseListenLinks(profileId);
  const [linkCounts, tippingStats, profileViews, artistRules, alertFans] =
    await Promise.all([
      db
        .select({
          totalActive: count(),
          musicActive: drizzleSql<number>`count(*) filter (where ${socialLinks.platformType} = 'dsp' OR ${socialLinks.platform} = ${sqlAny(DSP_PLATFORMS)})`,
        })
        .from(socialLinks)
        .where(
          and(
            eq(socialLinks.creatorProfileId, profileId),
            eq(socialLinks.state, 'active')
          )
        )
        .then(r => r[0]),
      fetchTippingStats(profileId),
      readAuthorizedProfileViews(appUserId).catch(error => {
        logger.warn('Authorized analytics unavailable for chat context', {
          profileId,
          error,
        });
        return null;
      }),
      listEnforcedArtistRules(profileId).catch(error => {
        logger.warn('Artist rules unavailable for chat context', {
          profileId,
          error,
        });
        return [];
      }),
      readAlertFans(profileId),
    ]);

  return {
    displayName: result.displayName ?? result.username,
    username: result.username,
    bio: result.bio,
    genres: result.genres ?? [],
    spotifyFollowers: null,
    spotifyPopularity: null,
    spotifyConnected: Boolean(result.spotifyId),
    spotifyUrl: result.spotifyUrl,
    appleMusicUrl: result.appleMusicUrl,
    profileViews,
    alertFans,
    hasSocialLinks: Number(linkCounts?.totalActive ?? 0) > 0,
    hasMusicLinks: resolveHasMusicLinks({
      dspSocialLinkCount: Number(linkCounts?.musicActive ?? 0),
      releaseListenLinkCount: await releaseListenCount,
      spotifyUrl: result.spotifyUrl,
      appleMusicUrl: result.appleMusicUrl,
    }),
    tippingStats,
    artistRules,
    visibility: profileVisibility(result),
    spotifyReleaseSyncedAt: result.spotifyReleaseSyncedAt,
  };
}
