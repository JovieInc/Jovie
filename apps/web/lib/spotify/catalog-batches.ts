import { captureError } from '@/lib/error-tracking';
import type { SpotifyAlbumFull, SpotifyTrackFull } from '@/lib/spotify';
import { spotifyClient } from './client';

/**
 * Get multiple albums in a single request (max 20)
 */
export async function getSpotifyAlbums(
  albumIds: string[],
  market: string = 'US',
  signal?: AbortSignal
): Promise<SpotifyAlbumFull[]> {
  if (albumIds.length === 0) {
    return [];
  }

  const chunks: string[][] = [];
  for (let i = 0; i < albumIds.length; i += 20) {
    chunks.push(albumIds.slice(i, i + 20));
  }

  const albums: SpotifyAlbumFull[] = [];

  try {
    for (const chunk of chunks) {
      const data = await spotifyClient.requestJson<{
        albums: SpotifyAlbumFull[];
      }>(
        `/albums?ids=${chunk.join(',')}&market=${market}`,
        ...(signal ? [{ signal }] : [])
      );
      albums.push(...data.albums.filter(Boolean));
    }

    return albums;
  } catch (error) {
    await captureError('Failed to fetch Spotify albums batch', error, {
      albumIdsCount: albumIds.length,
      operation: 'getSpotifyAlbums',
    });
    return [];
  }
}

/**
 * Get multiple tracks in a single request (max 50)
 */
export async function getSpotifyTracks(
  trackIds: string[],
  market: string = 'US',
  signal?: AbortSignal
): Promise<SpotifyTrackFull[]> {
  if (trackIds.length === 0) {
    return [];
  }

  const chunks: string[][] = [];
  for (let i = 0; i < trackIds.length; i += 50) {
    chunks.push(trackIds.slice(i, i + 50));
  }

  console.info(
    `[spotify] getSpotifyTracks: fetching ${trackIds.length} track(s) in ${chunks.length} chunk(s)`
  );

  const tracks: SpotifyTrackFull[] = [];

  try {
    for (const chunk of chunks) {
      const data = await spotifyClient.requestJson<{
        tracks: SpotifyTrackFull[];
      }>(
        `/tracks?ids=${chunk.join(',')}&market=${market}`,
        ...(signal ? [{ signal }] : [])
      );
      tracks.push(...data.tracks.filter(Boolean));
    }

    return tracks;
  } catch (error) {
    await captureError('Failed to fetch Spotify tracks batch', error, {
      trackIdsCount: trackIds.length,
      operation: 'getSpotifyTracks',
    });
    return [];
  }
}
