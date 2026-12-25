import 'server-only';

import { sameCatalogArtist, sameCatalogName } from './catalog-names';

/**
 * The catalog artist is the credited artist, or exactly one published
 * MusicBrainz name alias. A missing alias list, or an alias lookup that
 * fails, is not a match.
 */
export async function confirmedCatalogArtist(
  confirmed: string,
  credited: string,
  artistId: string | undefined,
  signal: AbortSignal
): Promise<boolean> {
  if (sameCatalogName(confirmed, credited)) return true;
  if (!artistId) return false;
  try {
    const { lookupMusicBrainzArtistNameAliases } = await import(
      '@/lib/dsp-enrichment/providers/musicbrainz-artist-aliases'
    );
    const aliases = await lookupMusicBrainzArtistNameAliases(artistId, signal);
    return sameCatalogArtist(confirmed, credited, aliases);
  } catch (error) {
    if (signal.aborted) throw error;
    return false;
  }
}
