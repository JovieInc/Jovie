import 'server-only';

import { desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { isSpotifyAvailable, spotifyClient } from '@/lib/spotify';
import { logger } from '@/lib/utils/logger';

export interface ArtistReach {
  /** Spotify followers; null when unknown. */
  readonly followers: number | null;
  readonly name: string | null;
  /** Spotify was configured but did not answer; the reach is unconfirmed. */
  readonly unavailable?: boolean;
}

/**
 * Current reach for a Spotify artist: a stored count on any Jovie profile for
 * that artist when present, otherwise one Spotify lookup. Returns
 * `followers: null` when neither source answers, with `unavailable` when
 * Spotify was asked and failed; callers decide whether that fails closed.
 */
export async function lookupArtistReach(
  spotifyArtistId: string,
  signal?: AbortSignal
): Promise<ArtistReach> {
  const [stored] = await db
    .select({
      followers: creatorProfiles.spotifyFollowers,
      name: creatorProfiles.displayName,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.spotifyId, spotifyArtistId))
    .orderBy(desc(creatorProfiles.spotifyFollowers))
    .limit(1);

  if (typeof stored?.followers === 'number') {
    return { followers: stored.followers, name: stored.name ?? null };
  }
  if (!isSpotifyAvailable()) {
    return { followers: null, name: stored?.name ?? null };
  }
  try {
    const artist = signal
      ? await spotifyClient.getArtist(spotifyArtistId, { signal })
      : await spotifyClient.getArtist(spotifyArtistId);
    return {
      followers: artist.reachKnown === false ? null : artist.followerCount,
      name: stored?.name ?? artist.name ?? null,
    };
  } catch (error) {
    logger.warn('Claim reach lookup failed', {
      error: error instanceof Error ? error.message : 'unknown',
    });
    return { followers: null, name: stored?.name ?? null, unavailable: true };
  }
}
