import { MUSICBRAINZ_URL_REL_BUDGET_MS } from '@/lib/dsp-enrichment/providers/musicbrainz-retry';
import type { MusicBrainzRelation } from '@/lib/dsp-enrichment/types';
import { logger } from '@/lib/utils/logger';

import type { IsrcUrlRelLookup, ResolvedDspLink } from './in-house-contracts';
import { musicBrainzDegradation } from './musicbrainz-degradation';
import type { ProviderHealth } from './provider-outcome';

/**
 * One ISRC read for the recording id and its url-rels. A failure is a
 * partial answer, not an empty list the caller can mistake for "no links".
 */
export async function lookupIsrcUrlRels(input: {
  readonly isrc: string;
  readonly signal?: AbortSignal;
  readonly linksFromRelations: (
    relations: readonly MusicBrainzRelation[] | undefined
  ) => readonly ResolvedDspLink[];
  readonly record: ProviderHealth['record'];
}): Promise<IsrcUrlRelLookup> {
  const budget = AbortSignal.timeout(MUSICBRAINZ_URL_REL_BUDGET_MS);
  const limited = input.signal
    ? AbortSignal.any([input.signal, budget])
    : budget;
  try {
    const { lookupMusicBrainzIsrcRecording } = await import(
      '@/lib/dsp-enrichment/providers/musicbrainz'
    );
    const recording = await lookupMusicBrainzIsrcRecording(input.isrc, limited);
    return {
      links: input.linksFromRelations(recording.relations ?? []),
      mbid: recording.id,
      degraded: [],
    };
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
    logger.warn('MusicBrainz ISRC url-rel lookup failed', {
      isrc: input.isrc,
      reason: degraded.reason,
    });
    return { links: [], mbid: null, degraded: [degraded] };
  }
}
