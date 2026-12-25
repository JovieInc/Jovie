import {
  AppleMusicError,
  bulkLookupByIsrc,
  getAlbum,
  isAppleMusicAvailable,
  MAX_ISRC_BATCH_SIZE,
} from '@/lib/dsp-enrichment/providers/apple-music';
import type { AppleMusicTrack } from '@/lib/dsp-enrichment/types';
import { lookupAppleMusicByIsrc } from './provider-links';

// https://developer.apple.com/documentation/applemusicapi/get-multiple-catalog-songs-by-isrc
export async function loadAppleTracks(isrcs: Set<string>, storefront: string) {
  const tracks = new Map<string, AppleMusicTrack>();
  if (!isrcs.size || !isAppleMusicAvailable()) return tracks;

  async function load(batch: string[]): Promise<void> {
    try {
      const matches = await bulkLookupByIsrc(batch, { storefront });
      for (const [isrc, track] of matches) tracks.set(isrc, track);
    } catch (error) {
      // Split only input errors. Retrying a rate limit or outage for every
      // song would amplify it. Unmatched recordings still get iTunes below.
      if (
        batch.length === 1 ||
        !(error instanceof AppleMusicError) ||
        ![400, 404, 422].includes(error.statusCode ?? 0)
      )
        return;
      const middle = Math.floor(batch.length / 2);
      await load(batch.slice(0, middle));
      await load(batch.slice(middle));
    }
  }
  const ids = [...isrcs];
  for (let i = 0; i < ids.length; i += MAX_ISRC_BATCH_SIZE) {
    await load(ids.slice(i, i + MAX_ISRC_BATCH_SIZE));
  }
  return tracks;
}

/**
 * Derive album URL from a MusicKit song URL when possible.
 */
function deriveAlbumUrl(songUrl: string): string | null {
  if (!songUrl.includes('/album/')) return null;
  try {
    const parsed = new URL(songUrl);
    parsed.search = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Attempt to resolve the album URL via the album relationship for /song/ URLs.
 */
async function resolveAlbumFromRelationship(
  track: { relationships?: { albums?: { data?: { id: string }[] } } },
  storefront: string
): Promise<string | null> {
  const albumId = track.relationships?.albums?.data?.[0]?.id;
  if (!albumId) return null;
  try {
    const album = await getAlbum(albumId, { storefront });
    return album?.attributes?.url ?? null;
  } catch {
    return null;
  }
}

/**
 * Look up Apple Music URL for a given ISRC, trying MusicKit first then iTunes.
 */
export async function lookupAppleMusic(
  track: AppleMusicTrack | undefined,
  isrc: string,
  storefront: string
): Promise<{
  url: string;
  externalId: string | null;
  source: string;
  previewUrl: string | null;
  trackName: string | null;
  artistName: string | null;
} | null> {
  // Try MusicKit API first (officially supports ISRC filtering)
  if (track?.attributes?.url) {
    try {
      const songUrl = track.attributes.url;
      const albumUrl =
        deriveAlbumUrl(songUrl) ??
        (await resolveAlbumFromRelationship(track, storefront));
      return {
        url: albumUrl ?? songUrl,
        externalId: track.id,
        source: 'musickit_isrc',
        previewUrl:
          track.attributes.previews?.find(preview =>
            preview.url?.startsWith('https://')
          )?.url ?? null,
        trackName: track.attributes.name ?? null,
        artistName: track.attributes.artistName ?? null,
      };
    } catch {
      // MusicKit failed, will try iTunes fallback below
    }
  }

  // Fall back to iTunes Search API (undocumented ISRC support)
  try {
    const itunesResult = await lookupAppleMusicByIsrc(isrc, { storefront });
    if (itunesResult) {
      return {
        url: itunesResult.url,
        externalId: itunesResult.trackId,
        source: 'itunes_isrc',
        previewUrl: itunesResult.previewUrl,
        trackName: itunesResult.trackName,
        artistName: itunesResult.artistName,
      };
    }
  } catch {
    // Both APIs failed
  }

  return null;
}
