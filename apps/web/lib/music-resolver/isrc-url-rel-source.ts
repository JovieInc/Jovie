import { MUSICBRAINZ_URL_REL_BUDGET_MS } from '@/lib/dsp-enrichment/providers/musicbrainz-retry';
import type { MusicBrainzRelation } from '@/lib/dsp-enrichment/types';
import { logger } from '@/lib/utils/logger';

import type { IsrcUrlRelLookup, ResolvedDspLink } from './in-house-contracts';
import { musicBrainzDegradation } from './musicbrainz-degradation';
import {
  isFreshMusicBrainzIsrc,
  readMusicBrainzIsrcCache,
  writeMusicBrainzIsrcCache,
} from './musicbrainz-isrc-cache';
import type { ProviderHealth } from './provider-outcome';

function fromCache(
  input: {
    readonly linksFromRelations: (
      relations: readonly MusicBrainzRelation[] | undefined
    ) => readonly ResolvedDspLink[];
  },
  cached: {
    readonly mbid: string | null;
    readonly relations: readonly MusicBrainzRelation[];
  },
  degraded: IsrcUrlRelLookup['degraded']
): IsrcUrlRelLookup {
  return {
    links: input.linksFromRelations(cached.relations),
    mbid: cached.mbid,
    degraded,
  };
}

/**
 * A fresh cached ISRC recording skips the live read. Otherwise a fast id
 * read runs, then the slow url-rel include. A failed refresh serves the
 * retained copy as stale, except a 429, which stays rate_limited.
 */
export async function lookupIsrcUrlRels(input: {
  readonly isrc: string;
  readonly signal?: AbortSignal;
  readonly now?: number;
  readonly linksFromRelations: (
    relations: readonly MusicBrainzRelation[] | undefined
  ) => readonly ResolvedDspLink[];
  readonly record: ProviderHealth['record'];
}): Promise<IsrcUrlRelLookup> {
  const now = input.now ?? Date.now();
  const cached = await readMusicBrainzIsrcCache(input.isrc);
  if (cached && isFreshMusicBrainzIsrc(cached, now)) {
    return fromCache(input, cached, []);
  }

  const budget = AbortSignal.timeout(MUSICBRAINZ_URL_REL_BUDGET_MS);
  const limited = input.signal
    ? AbortSignal.any([input.signal, budget])
    : budget;
  let mbid: string | null = null;
  try {
    const { lookupMusicBrainzIsrcId, lookupMusicBrainzIsrcRecording } =
      await import('@/lib/dsp-enrichment/providers/musicbrainz');
    try {
      const id = await lookupMusicBrainzIsrcId(input.isrc, limited);
      if (typeof id === 'string') mbid = id;
    } catch (error) {
      if (input.signal?.aborted || limited.aborted) throw error;
    }
    const recording = await lookupMusicBrainzIsrcRecording(input.isrc, limited);
    const resolved = {
      mbid: recording.id ?? mbid,
      relations: recording.relations ?? [],
    };
    await writeMusicBrainzIsrcCache(input.isrc, resolved, now);
    return fromCache(input, resolved, []);
  } catch (error) {
    if (input.signal?.aborted) throw error;
    const degraded = musicBrainzDegradation(error);
    input.record(
      'musicbrainz',
      degraded.reason === 'timeout'
        ? { status: 'timeout' }
        : degraded.reason === 'rate_limited'
          ? { status: 'rate_limited', retryAfterMs: null }
          : { status: 'upstream_error', httpStatus: null }
    );
    if (degraded.reason !== 'rate_limited' && cached) {
      logger.warn('MusicBrainz ISRC url-rel lookup served a retained copy', {
        isrc: input.isrc,
        reason: degraded.reason,
      });
      return fromCache(input, cached, [
        { source: 'musicbrainz', reason: 'stale' },
      ]);
    }
    logger.warn('MusicBrainz ISRC url-rel lookup failed', {
      isrc: input.isrc,
      reason: degraded.reason,
      keptMbid: mbid !== null,
    });
    return { links: [], mbid, degraded: [degraded] };
  }
}
