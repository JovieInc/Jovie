import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { resolveInHouse } from './in-house';
import type { InHouseSources } from './in-house-contracts';
import { createProviderHealth } from './provider-outcome';

function sourcesWith(
  health: ReturnType<typeof createProviderHealth>,
  behaviour: (record: ReturnType<typeof createProviderHealth>) => void
): InHouseSources {
  const unused = async () => [] as never;
  return {
    health,
    trackByIsrc: async () => {
      behaviour(health);
      return [];
    },
    trackByUrl: async () => null,
    searchTracks: async () => {
      behaviour(health);
      return [];
    },
    albumByUpc: async () => null,
    albumByUrl: async () => null,
    searchAlbums: async () => {
      behaviour(health);
      return [];
    },
    artistCandidates: async () => {
      behaviour(health);
      return [];
    },
    artistByUrl: async () => [],
    artistByMbid: async () => null,
    urlRelsForIsrc: unused as unknown as InHouseSources['urlRelsForIsrc'],
  };
}

describe('resolveInHouse degradation reporting', () => {
  it('reports an upstream error instead of a false absence when a provider failed', async () => {
    const health = createProviderHealth();
    const result = await resolveInHouse(
      { kind: 'track', artist: 'Artist', title: 'Song' },
      sourcesWith(health, record =>
        record.record('apple_music', {
          status: 'rate_limited',
          retryAfterMs: 0,
        })
      )
    );

    expect(result.status).toBe('upstream_error');
    expect(result.degraded).toEqual([
      { source: 'apple_music', reason: 'rate_limited' },
    ]);
    expect(health.statuses()).toEqual({ apple_music: 'rate_limited' });
  });

  it('keeps no_match when every provider answered honestly', async () => {
    const health = createProviderHealth();
    const result = await resolveInHouse(
      { kind: 'track', artist: 'Artist', title: 'Song' },
      sourcesWith(health, record =>
        record.record('apple_music', { status: 'not_found' })
      )
    );

    expect(result.status).toBe('no_match');
    expect(result.degraded).toBeUndefined();
  });

  it('keeps a resolved answer while still exposing a degraded sibling', async () => {
    const health = createProviderHealth();
    const sources: InHouseSources = {
      ...sourcesWith(health, () => {}),
      trackByIsrc: async () => {
        health.record('deezer', { status: 'timeout' });
        return [
          {
            provider: 'apple_music',
            title: 'Song',
            artist: 'Artist',
            url: 'https://music.apple.com/us/album/song/1',
            isrc: 'USABC1234567',
            upc: null,
            provenance: 'apple_music_isrc',
            confidence: 0.92,
          },
        ];
      },
      urlRelsForIsrc: async () => [],
    };

    const result = await resolveInHouse(
      { kind: 'track', isrc: 'USABC1234567' },
      sources
    );

    expect(result.status).toBe('resolved');
    expect(result.degraded).toEqual([{ source: 'deezer', reason: 'timeout' }]);
    expect(health.statuses()).toEqual({ deezer: 'timeout' });
  });

  it('leaves the source contract usable without a health ledger', async () => {
    const { health: _omitted, ...withoutHealth } = sourcesWith(
      createProviderHealth(),
      () => {}
    );
    const result = await resolveInHouse(
      { kind: 'track', artist: 'Artist', title: 'Song' },
      withoutHealth as InHouseSources
    );
    expect(result.status).toBe('no_match');
  });
});
