import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { type InHouseSources, resolveInHouse } from './in-house';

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

const album = {
  provider: 'apple_music',
  title: 'Never Say A Word',
  artist: 'Tim White',
  url: 'https://music.apple.com/us/album/1745083990',
  upc: '198391390616',
  provenance: 'upc_exact',
  confidence: 0.92,
};

describe('in-house album URL resolution (JOV-17465)', () => {
  it('finds the other services for an album URL by its exact UPC', async () => {
    const spotifyAlbum = {
      ...album,
      provider: 'spotify',
      url: 'https://open.spotify.com/album/5YkdYrO76wLf0fl62y5rSQ',
      upc: '198391390616',
    };
    const albumsByUpc = vi.fn(async () => [
      { ...album, upc: '198391390616' },
      {
        ...spotifyAlbum,
        url: 'https://open.spotify.com/album/otherMarketEditionId1',
      },
      {
        ...album,
        provider: 'deezer',
        url: 'https://www.deezer.com/album/583315242',
        upc: '0198391390616',
      },
      {
        ...album,
        provider: 'deezer',
        url: 'https://www.deezer.com/album/999',
        upc: '111111111111',
      },
    ]);
    const result = await resolveInHouse(
      { kind: 'album', url: spotifyAlbum.url },
      sources({ albumByUrl: async () => spotifyAlbum, albumsByUpc })
    );
    expect(albumsByUpc).toHaveBeenCalledWith('198391390616', 'US');
    expect(result.status).toBe('resolved');
    expect(result.links.map(link => link.url)).toEqual([
      album.url,
      'https://www.deezer.com/album/583315242',
      spotifyAlbum.url,
    ]);
  });
});
