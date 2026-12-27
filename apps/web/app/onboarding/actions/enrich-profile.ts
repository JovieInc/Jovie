/**
 * Profile enrichment from DSP data during onboarding.
 *
 * Apply Spotify data without the dormant vendor (JOV-7323).
 */

'use server';

import { and, eq } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { getCachedAuth } from '@/lib/auth/cached';
import { getClaimVerificationReach } from '@/lib/claim/claim-verification.server';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { setAllEnrichmentStatuses } from '@/lib/dsp-enrichment/enrichment-status';
import {
  getBestSpotifyImageUrl,
  getSpotifyArtistProfile,
} from '@/lib/dsp-enrichment/providers/spotify';
import { captureError } from '@/lib/error-tracking';
import { refreshFeaturedPlaylistFallbackCandidate } from '@/lib/profile/featured-playlist-fallback';
import { buildThemeWithProfileAccent } from '@/lib/profile/profile-theme.server';
import { logger } from '@/lib/utils/logger';
import { uploadRemoteAvatar } from './avatar';

export interface EnrichedProfileData {
  name: string | null;
  imageUrl: string | null;
  bio: string | null;
  genres: string[];
  followers: number | null;
}

async function uploadProfileImage(
  profileId: string,
  imageUrl: string,
  imageSource: 'spotify',
  spotifyArtistId: string,
  result: EnrichedProfileData,
  profileUpdates: Partial<typeof creatorProfiles.$inferInsert>
): Promise<void> {
  try {
    const cookieStore = await cookies();
    const uploaded = await uploadRemoteAvatar({
      imageUrl,
      cookieHeader: cookieStore.toString(),
      maxRetries: 2,
    });
    if (uploaded) {
      profileUpdates.avatarUrl = uploaded.blobUrl;
      result.imageUrl = uploaded.blobUrl;
      logger.info('Artist image uploaded during onboarding enrichment', {
        profileId,
        spotifyArtistId,
        source: imageSource,
      });
    }
  } catch (error) {
    await captureError(
      'Failed to upload artist image during onboarding enrichment',
      error,
      { profileId, spotifyArtistId }
    );
  }
}

async function loadSpotifyArtistIfNeeded(
  spotifyArtistId: string
): Promise<Awaited<ReturnType<typeof getSpotifyArtistProfile>> | null> {
  if (!spotifyArtistId) return null;

  const [result] = await Promise.allSettled([
    getSpotifyArtistProfile(spotifyArtistId),
  ]);

  if (result.status === 'rejected') {
    await captureError(
      'Spotify artist fetch failed during onboarding enrichment',
      result.reason,
      { spotifyArtistId }
    );
    return null;
  }

  return result.value;
}

function buildEnrichmentUpdates(
  profile: {
    displayNameLocked: boolean | null;
    displayName: string | null;
    usernameNormalized: string;
    username: string;
  },
  artist: Awaited<ReturnType<typeof getSpotifyArtistProfile>> | null,
  spotifyUrl: string,
  spotifyArtistId: string,
  result: EnrichedProfileData,
  profileUpdates: Partial<typeof creatorProfiles.$inferInsert>
): void {
  // During onboarding, always overwrite unless user explicitly locked it.
  // The displayName at this point is either the handle or a Clerk-derived
  // name — neither is the artist's real name.
  const enrichedName = artist?.name;
  if (enrichedName && !profile.displayNameLocked) {
    profileUpdates.displayName = enrichedName;
    result.name = enrichedName;
  }

  // Genres, followers, popularity from Spotify
  if (artist?.genres && artist.genres.length > 0) {
    const cappedGenres = artist.genres.slice(0, 3);
    profileUpdates.genres = cappedGenres;
    result.genres = cappedGenres;
  }
  if (artist?.followers) {
    profileUpdates.spotifyFollowers = artist.followers.total;
    result.followers = artist.followers.total;
  }
  if (artist?.popularity != null) {
    profileUpdates.spotifyPopularity = artist.popularity;
  }

  // Save Spotify URL and ID so DSP links render on the public profile
  if (spotifyUrl) profileUpdates.spotifyUrl = spotifyUrl;
  if (spotifyArtistId) profileUpdates.spotifyId = spotifyArtistId;
}

async function applyImageEnrichmentIfNeeded(
  profile: {
    id: string;
    avatarLockedByUser: boolean | null;
    avatarUrl: string | null;
  },
  artist: Awaited<ReturnType<typeof getSpotifyArtistProfile>> | null,
  spotifyArtistId: string,
  result: EnrichedProfileData,
  profileUpdates: Partial<typeof creatorProfiles.$inferInsert>
): Promise<void> {
  if (profile.avatarLockedByUser || profile.avatarUrl) return;
  const imageUrl = getBestSpotifyImageUrl(artist?.images ?? []);
  if (!imageUrl) return;
  const imageSource = 'spotify';
  await uploadProfileImage(
    profile.id,
    imageUrl,
    imageSource,
    spotifyArtistId,
    result,
    profileUpdates
  );
}

/**
 * Enrich a creator profile from Spotify.
 *
 * Called synchronously during onboarding after a user connects their
 * Spotify artist profile. Fetches and saves:
 * - Display name (from Spotify)
 * - Profile photo (from Spotify, uploaded to blob storage)
 * - Genres, followers, popularity (from Spotify)
 *
 * Returns the enriched data for display in the profile review step.
 */
export async function enrichProfileFromDsp(
  spotifyArtistId: string,
  spotifyUrl: string
): Promise<EnrichedProfileData> {
  // Block enrichment for blacklisted Spotify artist IDs
  const { isBlacklistedSpotifyId } = await import('@/lib/spotify/blacklist');
  if (isBlacklistedSpotifyId(spotifyArtistId)) {
    return {
      name: null,
      imageUrl: null,
      bio: null,
      genres: [],
      followers: null,
    };
  }

  const { userId } = await getCachedAuth();
  if (!userId) {
    throw new Error('Unauthorized');
  }

  // Fetch profile via app user ID → users → creator_profiles join
  const [profile] = await db
    .select({
      id: creatorProfiles.id,
      displayName: creatorProfiles.displayName,
      displayNameLocked: creatorProfiles.displayNameLocked,
      avatarUrl: creatorProfiles.avatarUrl,
      avatarLockedByUser: creatorProfiles.avatarLockedByUser,
      bio: creatorProfiles.bio,
      genres: creatorProfiles.genres,
      spotifyFollowers: creatorProfiles.spotifyFollowers,
      spotifyPopularity: creatorProfiles.spotifyPopularity,
      usernameNormalized: creatorProfiles.usernameNormalized,
      username: creatorProfiles.username,
      spotifyUrl: creatorProfiles.spotifyUrl,
      spotifyId: creatorProfiles.spotifyId,
      theme: creatorProfiles.theme,
      appleMusicUrl: creatorProfiles.appleMusicUrl,
      appleMusicId: creatorProfiles.appleMusicId,
      youtubeUrl: creatorProfiles.youtubeUrl,
      youtubeMusicId: creatorProfiles.youtubeMusicId,
      deezerId: creatorProfiles.deezerId,
      tidalId: creatorProfiles.tidalId,
      soundcloudId: creatorProfiles.soundcloudId,
    })
    .from(creatorProfiles)
    .innerJoin(users, eq(users.id, creatorProfiles.userId))
    .where(and(eq(users.id, userId), eq(creatorProfiles.isClaimed, true)))
    .limit(1);

  if (!profile) {
    throw new Error('Profile not found');
  }

  // Claim integrity: never copy a high-reach artist's name, photo or bio onto
  // a profile that is not linked to that artist (verification pending or
  // never requested). See lib/claim/claim-verification.ts.
  if (
    profile.spotifyId !== spotifyArtistId &&
    (await getClaimVerificationReach(spotifyArtistId)) !== null
  ) {
    return {
      name: profile.displayName,
      imageUrl: profile.avatarUrl,
      bio: profile.bio,
      genres: [],
      followers: null,
    };
  }

  // Set all enrichment sub-statuses to 'enriching' at the start
  await setAllEnrichmentStatuses(db, profile.id, 'enriching');

  const result: EnrichedProfileData = {
    name: profile.displayName,
    imageUrl: profile.avatarUrl,
    bio: profile.bio,
    genres: [],
    followers: null,
  };

  const artist = await loadSpotifyArtistIfNeeded(spotifyArtistId);
  // Build profile updates
  const profileUpdates: Partial<typeof creatorProfiles.$inferInsert> = {};
  buildEnrichmentUpdates(
    profile,
    artist,
    spotifyUrl,
    spotifyArtistId,
    result,
    profileUpdates
  );

  // Remove raw avatarUrl from mapping — onboarding handles avatar
  // separately via applyImageEnrichmentIfNeeded (upload to blob storage).
  delete profileUpdates.avatarUrl;

  await applyImageEnrichmentIfNeeded(
    profile,
    artist,
    spotifyArtistId,
    result,
    profileUpdates
  );

  // Apply profile updates — wrapped in try/catch so we still return
  // enriched data to the client even if the DB write fails.
  try {
    if (Object.keys(profileUpdates).length > 0) {
      if (typeof profileUpdates.avatarUrl === 'string') {
        profileUpdates.theme = await buildThemeWithProfileAccent({
          existingTheme: profile.theme,
          sourceUrl: profileUpdates.avatarUrl,
        });
      }
      profileUpdates.updatedAt = new Date();
      await db
        .update(creatorProfiles)
        .set(profileUpdates)
        .where(eq(creatorProfiles.id, profile.id));
    }
  } catch (error) {
    await captureError(
      'Failed to persist enrichment updates during onboarding',
      error,
      { profileId: profile.id, spotifyArtistId }
    );
  }

  void refreshFeaturedPlaylistFallbackCandidate({
    profileId: profile.id,
    usernameNormalized: profile.usernameNormalized,
    artistName: result.name ?? profile.displayName ?? profile.username,
    artistSpotifyId: spotifyArtistId,
  });

  return result;
}
