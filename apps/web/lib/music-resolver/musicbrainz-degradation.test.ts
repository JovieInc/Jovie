import { describe, expect, it } from 'vitest';

import { MusicBrainzError } from '@/lib/dsp-enrichment/providers/musicbrainz-retry';
import { CallerCancellationError } from '@/lib/resilience/caller-cancellation';

import { musicBrainzDegradation } from './musicbrainz-degradation';

describe('musicBrainzDegradation', () => {
  it('maps a budget abort and a 429 apart from an outage', () => {
    expect(
      musicBrainzDegradation(new MusicBrainzError('slow', undefined, 'TIMEOUT'))
    ).toEqual({ source: 'musicbrainz', reason: 'timeout' });
    expect(musicBrainzDegradation(new CallerCancellationError())).toEqual({
      source: 'musicbrainz',
      reason: 'timeout',
    });
    expect(
      musicBrainzDegradation(
        new MusicBrainzError('limited', 429, 'RATE_LIMITED')
      )
    ).toEqual({ source: 'musicbrainz', reason: 'rate_limited' });
    expect(
      musicBrainzDegradation(new MusicBrainzError('down', 503, 'RATE_LIMITED'))
    ).toEqual({ source: 'musicbrainz', reason: 'unavailable' });
    expect(musicBrainzDegradation(new Error('offline'))).toEqual({
      source: 'musicbrainz',
      reason: 'unavailable',
    });
  });
});
