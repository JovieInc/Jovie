import 'server-only';

import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { discogRecordings } from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import type { LocalArtistData, LocalTrackData } from '../matching';

/**
 * Fetch local tracks with ISRCs for a creator profile.
 */
export async function fetchLocalTracks(
  tx: DbOrTransaction,
  creatorProfileId: string
): Promise<LocalTrackData[]> {
  const tracks = await tx
    .select({
      id: discogRecordings.id,
      title: discogRecordings.title,
      isrc: discogRecordings.isrc,
    })
    .from(discogRecordings)
    .where(
      and(
        eq(discogRecordings.creatorProfileId, creatorProfileId),
        drizzleSql`${discogRecordings.isrc} IS NOT NULL`
      )
    )
    .orderBy(discogRecordings.createdAt)
    .limit(100);

  return tracks.map(t => ({
    id: t.id,
    title: t.title,
    isrc: t.isrc,
  }));
}

/**
 * Fetch local artist data for matching.
 */
export async function fetchLocalArtist(
  tx: DbOrTransaction,
  creatorProfileId: string,
  spotifyArtistId: string
): Promise<LocalArtistData | null> {
  const [profile] = await tx
    .select({
      id: creatorProfiles.id,
      displayName: creatorProfiles.displayName,
      usernameNormalized: creatorProfiles.usernameNormalized,
      spotifyId: creatorProfiles.spotifyId,
      spotifyFollowers: creatorProfiles.spotifyFollowers,
      genres: creatorProfiles.genres,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, creatorProfileId))
    .limit(1);

  if (!profile) {
    return null;
  }

  return {
    id: profile.id,
    name: profile.displayName ?? profile.usernameNormalized ?? 'Unknown Artist',
    spotifyId: profile.spotifyId === spotifyArtistId ? spotifyArtistId : null,
    followers: profile.spotifyFollowers ?? null,
    genres: profile.genres ?? null,
  };
}
