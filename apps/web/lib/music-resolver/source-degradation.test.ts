import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { createProviderHealth } from './provider-outcome';
import {
  degradationsFromHealth,
  mergeSourceDegradation,
} from './source-degradation';

describe('public source degradation', () => {
  it('names a failed lookup and omits a clean no-match', () => {
    const health = createProviderHealth();
    health.record('deezer', { status: 'upstream_error', httpStatus: 503 });
    health.record('spotify', { status: 'not_found' });
    health.record('apple_music', { status: 'skipped' });
    health.record('musicbrainz', { status: 'timeout' });

    expect(degradationsFromHealth(health)).toEqual([
      { source: 'deezer', reason: 'unavailable' },
      { source: 'musicbrainz', reason: 'timeout' },
    ]);
  });

  it('keeps an explicit MusicBrainz entry and appends the other failure', () => {
    const health = createProviderHealth();
    health.record('musicbrainz', { status: 'timeout' });
    health.record('spotify', {
      status: 'rate_limited',
      retryAfterMs: null,
    });

    expect(
      mergeSourceDegradation(
        [{ source: 'musicbrainz', reason: 'timeout' }],
        health
      )
    ).toEqual([
      { source: 'musicbrainz', reason: 'timeout' },
      { source: 'spotify', reason: 'rate_limited' },
    ]);
  });
});
