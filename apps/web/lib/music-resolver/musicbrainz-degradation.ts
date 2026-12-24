import { MusicBrainzError } from '@/lib/dsp-enrichment/providers/musicbrainz-retry';
import { CallerCancellationError } from '@/lib/resilience/caller-cancellation';

import type { MusicSourceDegradation } from './in-house-contracts';

/**
 * A MusicBrainz failure the public resolve may show without changing status.
 * 503 and a closed quota store are unavailable. 429 is rate_limited. An abort
 * that is not the caller's is a timeout.
 */
export function musicBrainzDegradation(error: unknown): MusicSourceDegradation {
  if (error instanceof MusicBrainzError) {
    if (error.errorCode === 'TIMEOUT') {
      return { source: 'musicbrainz', reason: 'timeout' };
    }
    if (
      error.statusCode === 429 ||
      (error.errorCode === 'RATE_LIMITED' && error.statusCode !== 503)
    ) {
      return { source: 'musicbrainz', reason: 'rate_limited' };
    }
  }
  if (
    error instanceof CallerCancellationError ||
    (error instanceof Error &&
      (error.name === 'TimeoutError' || error.name === 'AbortError'))
  ) {
    return { source: 'musicbrainz', reason: 'timeout' };
  }
  return { source: 'musicbrainz', reason: 'unavailable' };
}
