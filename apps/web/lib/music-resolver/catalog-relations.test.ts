import { describe, expect, it } from 'vitest';
import { catalogLinksFromRelations } from './catalog-relations';

function relation(resource: string, ended = false) {
  return {
    type: 'streaming music',
    'type-id': 'streaming-music',
    ended,
    url: { id: `url-${resource}`, resource },
  };
}

describe('catalog relationships', () => {
  it.each([
    ['soundcloud', 'https://soundcloud.com/artist/song'],
    ['bandcamp', 'https://artist.bandcamp.com/track/song'],
  ])('keeps a %s-only recording as one ordinary provider', (provider, url) => {
    expect(catalogLinksFromRelations([relation(url)], 'track')).toEqual([
      expect.objectContaining({ provider, url }),
    ]);
  });

  it('separates editions from tracks and drops conflicting or unrelated URLs', () => {
    const album = 'https://artist.bandcamp.com/album/album';
    const rels = [
      { ...relation(album), type: 'purchase for download' },
      relation('https://soundcloud.com/artist'),
      relation('https://tidal.com/track/1'),
      relation('https://tidal.com/track/2'),
      {
        ...relation('https://artist.bandcamp.com/track/song'),
        type: 'other databases',
      },
      relation('https://soundcloud.com/artist/ended', true),
    ];
    expect(catalogLinksFromRelations(rels, 'track')).toEqual([]);
    expect(catalogLinksFromRelations(rels, 'album')).toEqual([
      expect.objectContaining({ url: album }),
    ]);
  });
});
