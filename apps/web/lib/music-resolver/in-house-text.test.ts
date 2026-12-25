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

describe('in-house free-text track search (JOV-17466)', () => {
  it('offers every free-text hit as a choice when the text names no one song', async () => {
    const terms: string[] = [];
    const remaster = {
      ...apple,
      title: 'Signal Fire (Remastered)',
      url: 'https://music.apple.com/us/song/signal-fire/5678',
      provenance: 'exact_name',
      confidence: PROVENANCE_CONFIDENCE.exact_name,
    };
    const result = await resolveInHouse(
      { kind: 'track', text: 'signal fire' },
      sources({
        searchTracks: async (artist, title) => {
          terms.push(`${artist}|${title}`);
          return [
            apple,
            remaster,
            apple,
            { ...apple, url: 'https://example.com/song' },
          ];
        },
      })
    );
    expect(terms).toEqual(['|signal fire']);
    expect(result.status).toBe('ambiguous');
    expect(result.links).toEqual([]);
    expect(result.candidates).toEqual([
      { title: apple.title, artist: apple.artist, url: apple.url },
      { title: remaster.title, artist: remaster.artist, url: remaster.url },
    ]);
  });

  it('answers no_match when free text finds nothing', async () => {
    const result = await resolveInHouse(
      { kind: 'track', text: 'zzzz nothing' },
      sources()
    );
    expect(result.status).toBe('no_match');
  });

  it('resolves free text spelled "title artist" through the name ladder', async () => {
    const named = {
      ...apple,
      provenance: 'exact_name',
      confidence: PROVENANCE_CONFIDENCE.exact_name,
      durationMs: 200_000,
    };
    const result = await resolveInHouse(
      { kind: 'track', text: 'signal fire the artist' },
      sources({
        searchTracks: async () => [
          named,
          {
            ...named,
            provider: 'deezer',
            url: 'https://www.deezer.com/track/99',
          },
        ],
        trackByIsrc: async () => [
          apple,
          {
            ...apple,
            provider: 'spotify',
            url: 'https://open.spotify.com/track/4bc0TJNIiGEJjFYDwHuOjX',
            provenance: 'spotify_isrc',
          },
        ],
      })
    );
    expect(result.status).toBe('resolved');
    expect(result.title).toBe('Signal Fire');
    expect(result.artist).toBe('The Artist');
  });
});

it('fills a missing Apple destination only for the same Spotify recording and duration', async () => {
  const direct = {
    ...apple,
    provider: 'spotify',
    provenance: 'input_url',
    durationMs: 200000,
    url: 'https://open.spotify.com/track/4bc0TJNIiGEJjFYDwHuOjX',
  };
  const candidate = {
    ...apple,
    isrc: null,
    provenance: 'exact_name',
    durationMs: 200000,
  };
  const evidence = {
    ...candidate,
    provider: 'deezer',
    url: 'https://www.deezer.com/track/99',
    isrc: direct.isrc,
  };
  for (const [hit, accepted] of [
    [evidence, true],
    [{ ...evidence, isrc: 'USRC17607838' }, false],
    [{ ...evidence, durationMs: 250000 }, false],
  ] as const) {
    const result = await resolveInHouse(
      { kind: 'track', url: direct.url },
      sources({
        trackByUrl: async () => direct,
        searchTracks: async () => [candidate, hit],
      })
    );
    expect(result.links.some(l => l.url === apple.url)).toBe(accepted);
  }
});

it('keeps even an exact title and artist selectable in a public plain-name read', async () => {
  const result = await resolveInHouse(
    { kind: 'track', text: 'signal fire the artist', choicesOnly: true },
    sources({ searchTracks: async () => [apple] })
  );
  expect(result).toMatchObject({
    status: 'ambiguous',
    links: [],
    candidates: [{ title: apple.title, artist: apple.artist, url: apple.url }],
  });
});
