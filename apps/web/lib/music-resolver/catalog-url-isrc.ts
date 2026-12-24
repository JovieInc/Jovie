import 'server-only';

import { lookupMusicBrainzRecordingsByUrl } from '@/lib/dsp-enrichment/providers/musicbrainz-recording-url';
import { musicBrainzBudget } from '@/lib/dsp-enrichment/providers/musicbrainz-retry';
import { sameCatalogName } from './catalog-names';
import type { CatalogTrack, InHouseSources } from './in-house-contracts';
import { scoreCatalogMatch } from './match-confidence';
import { assessTrackSearch } from './track-name-match';

/**
 * An Apple catalog row often has the song and no ISRC, so the URL cannot fan
 * out. Adopt an ISRC only when the indexed URL recording and a duration-checked
 * search agree, or one of them abstains. A disagreement abstains.
 */
export async function recoverCatalogUrlIsrc(
  direct: CatalogTrack,
  sources: InHouseSources,
  territory: string
): Promise<string | null> {
  const [fromUrl, fromSearch] = await Promise.all([
    recordedUrlIsrc(direct),
    isrcFromCatalogSearch(direct, sources, territory),
  ]);
  if (fromUrl && fromSearch && fromUrl !== fromSearch) return null;
  return fromUrl ?? fromSearch;
}

async function recordedUrlIsrc(direct: CatalogTrack): Promise<string | null> {
  try {
    const recordings = await lookupMusicBrainzRecordingsByUrl(
      direct.url,
      musicBrainzBudget()
    );
    const matched = recordings.filter(
      row =>
        sameCatalogName(row.artist, direct.artist) &&
        sameCatalogName(row.title, direct.title) &&
        row.isrcs.length === 1
    );
    const codes = new Set(matched.flatMap(row => row.isrcs));
    const isrc = [...codes][0];
    return matched.length === 1 && codes.size === 1 && isrc ? isrc : null;
  } catch {
    return null;
  }
}

async function isrcFromCatalogSearch(
  direct: CatalogTrack,
  sources: InHouseSources,
  territory: string
): Promise<string | null> {
  if (!direct.durationMs) return null;
  let hits: readonly CatalogTrack[];
  try {
    hits = await sources.searchTracks(direct.artist, direct.title, territory);
  } catch {
    return null;
  }
  const assessed = assessTrackSearch(
    { title: direct.title, artist: direct.artist },
    hits.filter(hit => hit.url !== direct.url)
  );
  if (!assessed.isrc) return null;
  const agreed = assessed.tracks.some(hit => {
    if (hit.isrc?.toUpperCase() !== assessed.isrc) return false;
    const score = scoreCatalogMatch(
      'track',
      {
        title: direct.title,
        artist: direct.artist,
        durationMs: direct.durationMs,
      },
      hit
    );
    return (
      score.rejectReason === null &&
      score.reasons.includes('artist_exact') &&
      score.reasons.includes('title_exact') &&
      score.reasons.includes('duration_agreement')
    );
  });
  return agreed ? assessed.isrc : null;
}
