import 'server-only';

import type { MusicBrainzArtist } from '../types';
import {
  executeWithCircuitBreaker,
  isMusicBrainzId,
  MusicBrainzError,
  musicBrainzRequest,
  musicBrainzResponseId,
} from './musicbrainz';

/** Published names only. A search hint is not a name the artist uses. */
const NAME_ALIAS_TYPES = new Set(['Artist name', 'Legal name']);

type NameAlias = {
  name: string;
  type?: string;
  ended?: boolean;
};

export function musicBrainzNameAliases(artist: {
  aliases?: readonly NameAlias[] | null;
}): string[] {
  const names = new Set<string>();
  for (const alias of artist.aliases ?? []) {
    if (alias.ended === true) continue;
    if (!alias.type || !NAME_ALIAS_TYPES.has(alias.type)) continue;
    const name = alias.name.trim();
    if (name) names.add(name);
  }
  return [...names];
}

/**
 * Aliases for one artist. The request asks for aliases only, so it does not
 * widen the catalog artist lookup. A missing artist has no aliases. Any other
 * failure stays an error so the caller can abstain.
 */
export async function lookupMusicBrainzArtistNameAliases(
  artistId: string,
  signal?: AbortSignal
): Promise<readonly string[]> {
  if (!isMusicBrainzId(artistId)) return [];
  const normalizedId = artistId.toLowerCase();
  let response: Response | undefined;
  let artist: MusicBrainzArtist;
  try {
    artist = await executeWithCircuitBreaker(
      () =>
        musicBrainzRequest<MusicBrainzArtist>(
          `/artist/${encodeURIComponent(normalizedId)}?inc=aliases`,
          true,
          signal,
          value => {
            response = value;
          }
        ),
      signal
    );
  } catch (error) {
    if (error instanceof MusicBrainzError && error.statusCode === 404) {
      return [];
    }
    throw error;
  }
  const responseId = musicBrainzResponseId(response, normalizedId, 'artist');
  if (!responseId || artist.id?.toLowerCase() !== responseId) {
    throw new MusicBrainzError(
      'Mismatched artist response',
      502,
      'INVALID_RESPONSE'
    );
  }
  return musicBrainzNameAliases(artist);
}
