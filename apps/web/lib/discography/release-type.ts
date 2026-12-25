import type { ReleaseType } from './types';

export type SpotifyAlbumType = 'album' | 'single' | 'compilation';

const EP_MIN_TRACKS = 4;
const EP_MAX_TRACKS = 6;

export function isEpTitle(title?: string): boolean {
  return /(?:^|[\s-])EP$/i.test(title?.trim() ?? '');
}

/**
 * Spotify reports EPs as album_type="single". We infer EP classification from
 * track count or an explicit EP suffix.
 */
export function classifySpotifyReleaseType(
  albumType: SpotifyAlbumType,
  totalTracks: number,
  title?: string
): ReleaseType {
  if (
    albumType === 'single' &&
    (isEpTrackCount(totalTracks) || isEpTitle(title))
  ) {
    return 'ep';
  }

  return albumType;
}

export function isEpTrackCount(totalTracks: number): boolean {
  return totalTracks >= EP_MIN_TRACKS && totalTracks <= EP_MAX_TRACKS;
}
