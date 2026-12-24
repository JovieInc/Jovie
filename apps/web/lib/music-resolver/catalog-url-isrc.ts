import 'server-only';

import { lookupMusicBrainzRecordingsByUrl } from '@/lib/dsp-enrichment/providers/musicbrainz-recording-url';
import { musicBrainzBudget } from '@/lib/dsp-enrichment/providers/musicbrainz-retry';
import { confirmedCatalogArtist } from './catalog-artist';
import { sameCatalogName } from './catalog-names';
import { catalogUrlTarget } from './catalog-url';
import type { CatalogTrack, InHouseSources } from './in-house-contracts';
import {
  durationsAgree,
  scoreCatalogMatch,
  usableDuration,
} from './match-confidence';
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
    const signal = musicBrainzBudget();
    const recordings = await lookupMusicBrainzRecordingsByUrl(
      direct.url,
      signal
    );
    const named: typeof recordings = [];
    for (const row of recordings) {
      if (!sameCatalogName(row.title, direct.title)) continue;
      if (
        await confirmedCatalogArtist(
          direct.artist,
          row.artist,
          row.artistId,
          signal
        )
      ) {
        named.push(row);
      }
    }
    const singles = named.filter(row => row.isrcs.length === 1);
    const codes = new Set(singles.flatMap(row => row.isrcs));
    const single = [...codes][0];
    if (singles.length === 1 && codes.size === 1 && single) return single;
    const row = named.length === 1 ? named[0] : undefined;
    if (!row || row.isrcs.length < 2 || !isAdoptedCatalogTrackUrl(direct.url))
      return null;
    return confirmedRecordingIsrc(row, musicBrainzBudget());
  } catch {
    return null;
  }
}

/**
 * Several ISRCs name releases, not the song. Adopt one only when Deezer
 * confirms that artist, title and duration. Anything unchecked abstains.
 */
export async function confirmedRecordingIsrc(
  row: {
    readonly artist: string;
    readonly artistId?: string;
    readonly title: string;
    readonly durationMs?: number;
    readonly isrcs: readonly string[];
  },
  signal: AbortSignal
): Promise<string | null> {
  if (!usableDuration(row.durationMs) || row.isrcs.length < 2) return null;
  const { lookupDeezerByIsrcOutcome } = await import(
    '@/lib/discography/provider-links'
  );
  const matches: string[] = [];
  for (const isrc of row.isrcs) {
    signal.throwIfAborted();
    const outcome = await lookupDeezerByIsrcOutcome(isrc, { signal });
    if (outcome.status === 'not_found' || outcome.status === 'skipped')
      continue;
    if (outcome.status !== 'ok') return null;
    const confirmedTitle = outcome.value.title;
    const confirmedArtist = outcome.value.artistName;
    if (
      typeof confirmedTitle !== 'string' ||
      typeof confirmedArtist !== 'string' ||
      !sameCatalogName(confirmedTitle, row.title) ||
      !durationsAgree(row.durationMs, outcome.value.durationMs) ||
      !(await confirmedCatalogArtist(
        confirmedArtist,
        row.artist,
        row.artistId,
        signal
      ))
    ) {
      continue;
    }
    matches.push(isrc);
  }
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

function isAdoptedCatalogTrackUrl(href: string): boolean {
  const target = catalogUrlTarget(href);
  return (
    target?.kind === 'track' &&
    (target.provider === 'spotify' ||
      target.provider === 'youtube' ||
      target.provider === 'tidal')
  );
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
