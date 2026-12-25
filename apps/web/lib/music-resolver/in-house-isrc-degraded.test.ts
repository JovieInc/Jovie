import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  type InHouseSources,
  PROVENANCE_CONFIDENCE,
  resolveInHouse,
} from './in-house';

function sources(overrides: Partial<InHouseSources> = {}): InHouseSources {
  return {
    trackByIsrc: async () => [],
    trackByUrl: async () => null,
    searchTracks: async () => [],
    albumByUpc: async () => null,
    albumByUrl: async () => null,
    searchAlbums: async () => [],
    artistCandidates: async () => [],
    artistByUrl: async () => [],
    artistByMbid: async () => null,
    urlRelsForIsrc: async () => [],
    ...overrides,
  };
}

const apple = {
  provider: 'apple_music',
  title: 'Signal Fire',
  artist: 'The Artist',
  url: 'https://music.apple.com/us/song/signal-fire/1234',
  isrc: 'USRC17607839',
  upc: null,
  provenance: 'apple_music_isrc',
  confidence: PROVENANCE_CONFIDENCE.isrc_exact,
};

describe('ISRC resolve when MusicBrainz is partial', () => {
  it('keeps a partial ISRC answer and names a MusicBrainz timeout', async () => {
    const result = await resolveInHouse(
      { kind: 'track', isrc: 'USSM19922508' },
      sources({
        trackByIsrc: async () => [
          {
            ...apple,
            provider: 'deezer',
            url: 'https://www.deezer.com/track/99',
            provenance: 'deezer_isrc',
          },
          {
            ...apple,
            provider: 'spotify',
            url: 'https://open.spotify.com/track/4bc0TJNIiGEJjFYDwHuOjX',
            provenance: 'spotify_isrc',
          },
        ],
        urlRelsForIsrc: async () => ({
          links: [],
          mbid: null,
          degraded: [{ source: 'musicbrainz', reason: 'timeout' }],
        }),
      })
    );

    expect(result.status).toBe('resolved');
    expect(result.mbid).toBeNull();
    expect(result.degraded).toEqual([
      { source: 'musicbrainz', reason: 'timeout' },
    ]);
    expect(result.links.map(link => link.provider)).toEqual([
      'deezer',
      'spotify',
    ]);
  });

  it('keeps a recording id when only the url-rel hop times out', async () => {
    const mbid = '8d5ac86a-bca6-4e10-a915-f6807628a05e';
    const result = await resolveInHouse(
      { kind: 'track', isrc: 'USSM19922508' },
      sources({
        trackByIsrc: async () => [
          {
            ...apple,
            provider: 'deezer',
            url: 'https://www.deezer.com/track/99',
            provenance: 'deezer_isrc',
          },
        ],
        urlRelsForIsrc: async () => ({
          links: [],
          mbid,
          degraded: [{ source: 'musicbrainz', reason: 'timeout' }],
        }),
      })
    );

    expect(result.status).toBe('resolved');
    expect(result.mbid).toBe(mbid);
    expect(result.degraded).toEqual([
      { source: 'musicbrainz', reason: 'timeout' },
    ]);
    expect(result.links.map(link => link.provider)).toEqual(['deezer']);
  });

  it('copies the MusicBrainz recording id onto an ISRC resolve', async () => {
    const mbid = '8d5ac86a-bca6-4e10-a915-f6807628a05e';
    const result = await resolveInHouse(
      { kind: 'track', isrc: 'USSM19922508' },
      sources({
        trackByIsrc: async () => [
          {
            ...apple,
            provider: 'spotify',
            url: 'https://open.spotify.com/track/4bc0TJNIiGEJjFYDwHuOjX',
            provenance: 'spotify_isrc',
          },
        ],
        urlRelsForIsrc: async () => ({
          links: [
            {
              provider: 'youtube_music',
              url: 'https://music.youtube.com/watch?v=J6yWZUv9QJA',
              provenance: 'musicbrainz_url_rel',
              confidence: PROVENANCE_CONFIDENCE.musicbrainz_url_rel,
            },
          ],
          mbid,
          degraded: [],
        }),
      })
    );

    expect(result.status).toBe('resolved');
    expect(result.mbid).toBe(mbid);
    expect(result.degraded).toBeUndefined();
  });
});
