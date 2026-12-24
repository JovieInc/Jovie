import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const lookup = vi.hoisted(() => vi.fn());
const aliases = vi.hoisted(() => vi.fn());

vi.mock('@/lib/dsp-enrichment/providers/musicbrainz-recording-url', () => ({
  lookupMusicBrainzRecordingsByUrl: lookup,
}));
vi.mock('@/lib/dsp-enrichment/providers/musicbrainz-artist-aliases', () => ({
  lookupMusicBrainzArtistNameAliases: aliases,
}));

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

const appleUrl = {
  provider: 'apple_music',
  title: 'Never Gonna Give You Up',
  artist: 'Rick Astley',
  url: 'https://music.apple.com/us/album/1559885420?i=1559885421',
  isrc: null,
  upc: null,
  durationMs: 213_000,
  provenance: 'input_url',
  confidence: PROVENANCE_CONFIDENCE.input_url,
};

const deezer = {
  ...appleUrl,
  provider: 'deezer',
  url: 'https://www.deezer.com/track/3786363472',
  isrc: 'GBARL9300135',
  provenance: 'exact_name',
};

describe('Apple URL ISRC recovery', () => {
  beforeEach(() => {
    lookup.mockReset();
    aliases.mockReset();
    aliases.mockResolvedValue([]);
  });

  it('adopts an ISRC when the URL recording and the duration search agree or one abstains', async () => {
    lookup.mockResolvedValue([
      {
        id: '8f3471b5-7e6a-48da-86a9-c1c07a0f47ae',
        title: appleUrl.title,
        artist: appleUrl.artist,
        isrcs: ['GBARL9300135'],
      },
    ]);
    const agreed = await resolveInHouse(
      { kind: 'track', url: appleUrl.url },
      sources({
        trackByUrl: async () => appleUrl,
        searchTracks: async () => [deezer],
        trackByIsrc: async () => [deezer],
      })
    );
    expect(agreed).toMatchObject({
      status: 'resolved',
      isrc: 'GBARL9300135',
      artist: 'Rick Astley',
    });
    expect(agreed.links.map(link => link.url)).toEqual([appleUrl.url]);

    const urlOnly = await resolveInHouse(
      { kind: 'track', url: appleUrl.url },
      sources({
        trackByUrl: async () => appleUrl,
        searchTracks: async () => [],
        trackByIsrc: async () => [deezer],
      })
    );
    expect(urlOnly.isrc).toBe('GBARL9300135');
    expect(urlOnly.links.map(link => link.url)).toEqual([appleUrl.url]);

    lookup.mockRejectedValue(new Error('musicbrainz down'));
    const searchOnly = await resolveInHouse(
      { kind: 'track', url: appleUrl.url },
      sources({
        trackByUrl: async () => appleUrl,
        searchTracks: async () => [deezer],
        trackByIsrc: async () => [deezer],
      })
    );
    expect(searchOnly.isrc).toBe('GBARL9300135');
    expect(searchOnly.links.map(link => link.url)).toEqual([appleUrl.url]);
  });

  it('abstains when the URL recording and the duration search disagree, or duration does not agree', async () => {
    lookup.mockResolvedValue([
      {
        id: '8f3471b5-7e6a-48da-86a9-c1c07a0f47ae',
        title: appleUrl.title,
        artist: appleUrl.artist,
        isrcs: ['USRC17607839'],
      },
    ]);
    const disagreed = await resolveInHouse(
      { kind: 'track', url: appleUrl.url },
      sources({
        trackByUrl: async () => appleUrl,
        searchTracks: async () => [deezer],
      })
    );
    expect(disagreed.isrc).toBeNull();
    expect(disagreed.links.map(link => link.provider)).toEqual(['apple_music']);

    lookup.mockResolvedValue([]);
    const remix = await resolveInHouse(
      { kind: 'track', url: appleUrl.url },
      sources({
        trackByUrl: async () => appleUrl,
        searchTracks: async () => [{ ...deezer, durationMs: 180_000 }],
      })
    );
    expect(remix.isrc).toBeNull();
  });

  it('adopts the ISRC when the catalog artist is an exact name alias', async () => {
    const artistId = 'c0b2500e-0ea1-46a9-9b1e-5b8b0b0b0b0b';
    lookup.mockResolvedValue([
      {
        id: '8bb7fd50-377c-4d57-8f8f-c83d00790c16',
        title: 'Группа крови',
        artist: 'Кино',
        artistId,
        isrcs: ['RUB421401310'],
      },
    ]);
    aliases.mockResolvedValue(['Kino']);
    const kino = {
      ...appleUrl,
      title: 'Группа крови',
      artist: 'Kino',
      url: 'https://music.apple.com/us/album/1333010977?i=1333011553',
    };
    const resolved = await resolveInHouse(
      { kind: 'track', url: kino.url },
      sources({ trackByUrl: async () => kino, searchTracks: async () => [] })
    );
    expect(resolved.isrc).toBe('RUB421401310');
    expect(aliases).toHaveBeenCalledWith(artistId, expect.any(AbortSignal));
  });

  it('does not adopt an ISRC for a different artist or a partial alias', async () => {
    lookup.mockResolvedValue([
      {
        id: '8bb7fd50-377c-4d57-8f8f-c83d00790c16',
        title: 'Группа крови',
        artist: 'Кино',
        artistId: 'c0b2500e-0ea1-46a9-9b1e-5b8b0b0b0b0b',
        isrcs: ['RUB421401310'],
      },
    ]);
    aliases.mockResolvedValue(['Kino']);
    const other = {
      ...appleUrl,
      title: 'Группа крови',
      artist: 'Someone Else',
      url: 'https://music.apple.com/us/album/1333010977?i=1333011553',
    };
    const rejected = await resolveInHouse(
      { kind: 'track', url: other.url },
      sources({ trackByUrl: async () => other, searchTracks: async () => [] })
    );
    expect(rejected.isrc).toBeNull();

    const partial = await resolveInHouse(
      { kind: 'track', url: other.url },
      sources({
        trackByUrl: async () => ({ ...other, artist: 'Kin' }),
        searchTracks: async () => [],
      })
    );
    expect(partial.isrc).toBeNull();
  });
});
