import { describe, expect, it } from 'vitest';
import {
  type AppleCatalogAlbum,
  appleAlbumIdFromUrl,
  appleReleaseType,
  cleanAppleAlbumTitle,
  type LibraryReleaseForCompletion,
  selectIncompleteAppleMatches,
  selectMissingAppleAlbums,
} from './apple-music-catalog';

const album = (
  id: string,
  name: string,
  extra: Partial<AppleCatalogAlbum['attributes']> = {}
): AppleCatalogAlbum => ({
  id,
  attributes: {
    name,
    artistName: 'Tim White',
    trackCount: 4,
    url: `https://music.apple.com/us/album/x/${id}`,
    ...extra,
  },
});

// Shaped after Tim White's Apple Music catalog on 2026-11-08 (JOV-7140).
const apple = [
  album('1', 'All This Noise - EP', { upc: '0859712345678' }),
  album('2', 'All This Noise (Remixed) - EP'),
  album('3', "Don't Let Go (with ONE&TWO) - Single", {
    artistName: 'Tim White & ONE&TWO',
    trackCount: 1,
  }),
  album('4', 'Seaside Heights - Single', { trackCount: 1 }),
  album('5', "Love Don't Let Me Down - Single", { upc: '111' }),
  album('6', "Love Don't Let Me Down - Single", { upc: '222' }),
  album('7', 'Summer Hits 2017', { artistName: 'Various Artists' }),
  album('8', 'Take Me Over - Single', { trackCount: 1 }),
];

const library = [
  { title: 'Seaside Heights', upc: null, appleAlbumIds: [] },
  { title: "Love Don't Let Me Down", upc: '0111', appleAlbumIds: [] },
  { title: 'Something Else', upc: null, appleAlbumIds: ['8'] },
];

describe('selectMissingAppleAlbums', () => {
  it('finds only the releases the Library lacks', () => {
    expect(
      selectMissingAppleAlbums(apple, library).map(a =>
        cleanAppleAlbumTitle(a.attributes.name)
      )
    ).toEqual([
      'All This Noise',
      'All This Noise (Remixed)',
      "Don't Let Go (with ONE&TWO)",
    ]);
  });

  it('treats a title already in the Library as present (versions are a choice)', () => {
    const missing = selectMissingAppleAlbums(apple, library);
    expect(missing.map(a => a.id)).not.toContain('4');
    expect(missing.map(a => a.id)).not.toContain('6');
  });

  it('skips Various Artists compilations and already-linked Apple albums', () => {
    const ids = selectMissingAppleAlbums(apple, library).map(a => a.id);
    expect(ids).not.toContain('7');
    expect(ids).not.toContain('8');
  });

  it('matches UPCs regardless of leading zeros', () => {
    const missing = selectMissingAppleAlbums(
      [album('9', 'Renamed On Apple', { upc: '00859712345678' })],
      [{ title: 'All This Noise', upc: '859712345678', appleAlbumIds: [] }]
    );
    expect(missing).toEqual([]);
  });

  it('imports nothing twice within one catalog', () => {
    const dupes = [album('a', 'New One - Single'), album('b', 'New One')];
    expect(selectMissingAppleAlbums(dupes, [])).toHaveLength(1);
  });
});

describe('Apple album helpers', () => {
  it.each([
    [album('1', 'All This Noise - EP'), 'ep'],
    [album('2', 'Wheels Up - Single', { trackCount: 2 }), 'single'],
    [album('3', 'Debut', { trackCount: 10 }), 'album'],
    [album('4', 'Best Of', { isCompilation: true }), 'compilation'],
    [album('5', 'One Track', { trackCount: 1 }), 'single'],
  ] as const)('types %j as %s', (a, type) => {
    expect(appleReleaseType(a)).toBe(type);
  });

  it('reads album IDs from Apple album URLs only', () => {
    expect(
      appleAlbumIdFromUrl(
        'https://music.apple.com/us/album/all-this-noise-ep/1031580711'
      )
    ).toBe('1031580711');
    expect(
      appleAlbumIdFromUrl(
        'https://music.apple.com/us/artist/tim-white/859547284'
      )
    ).toBeNull();
  });
});

describe('selectIncompleteAppleMatches', () => {
  const row = (
    id: string,
    title: string,
    extra: Partial<LibraryReleaseForCompletion> = {}
  ): LibraryReleaseForCompletion => ({
    id,
    title,
    upc: null,
    appleAlbumIds: [],
    status: 'released',
    archived: false,
    hasReleaseDate: false,
    hasArtwork: false,
    ...extra,
  });

  // Shaped after the dogfood check's finding on 2026-11-28: two dateless,
  // artless copies of All This Noise and one of the remix EP.
  it('picks one stub row per title to complete from Apple', () => {
    const picks = selectIncompleteAppleMatches(
      [
        album('1', 'All This Noise - EP'),
        album('9', 'All This Noise - EP'),
        album('2', 'All This Noise (Remixed) - EP'),
      ],
      [
        row('a', 'All This Noise'),
        row('b', 'All This Noise'),
        row('c', 'All This Noise (Remixed)'),
      ]
    );
    expect(picks.map(p => [p.album.id, p.releaseId])).toEqual([
      ['1', 'a'],
      ['2', 'c'],
    ]);
  });

  it('leaves a title alone once any matching row is complete', () => {
    expect(
      selectIncompleteAppleMatches(
        [album('1', 'All This Noise - EP')],
        [
          row('a', 'All This Noise'),
          row('b', 'All This Noise', {
            hasReleaseDate: true,
            hasArtwork: true,
          }),
        ]
      )
    ).toEqual([]);
  });

  it('never completes archived or draft rows the artist owns', () => {
    expect(
      selectIncompleteAppleMatches(
        [album('1', 'All This Noise - EP'), album('2', 'Fall Away - Single')],
        [
          row('a', 'All This Noise', { archived: true }),
          row('b', 'Fall Away', { status: 'draft' }),
        ]
      )
    ).toEqual([]);
  });

  it('prefers the row already linked to the Apple album, then UPC', () => {
    const picks = selectIncompleteAppleMatches(
      [album('1', 'Renamed Upstream - EP', { upc: '0859712345678' })],
      [
        row('t', 'Something Else'),
        row('u', 'Different Title', { upc: '859712345678' }),
        row('i', 'Old Name', { appleAlbumIds: ['1'] }),
      ]
    );
    expect(picks.map(p => p.releaseId)).toEqual(['i']);
  });

  it('skips Various Artists compilations and albums with no match', () => {
    expect(
      selectIncompleteAppleMatches(
        [
          album('1', 'Summer Hits', { artistName: 'Various Artists' }),
          album('2', 'Brand New - Single'),
        ],
        [row('a', 'Summer Hits')]
      )
    ).toEqual([]);
  });

  // Two same-title Seaside Heights editions (JOV-14403 follow-up): the 2019
  // Vigel collab must not suppress the incomplete 2020 solo exact-ID row, and
  // a lone complete collab must not absorb the solo album's IDs.
  it('does not let a complete title sibling suppress an incomplete exact-ID edition', () => {
    const collab2019 = album('1673971806', 'Seaside Heights - Single', {
      artistName: 'Vigel & Tim White',
      trackCount: 1,
      releaseDate: '2019-03-08',
    });
    const solo2020 = album('1503062729', 'Seaside Heights - Single', {
      trackCount: 1,
      releaseDate: '2020-03-20',
    });
    const picks = selectIncompleteAppleMatches(
      [collab2019, solo2020],
      [
        row('collab', 'Seaside Heights', {
          appleAlbumIds: ['1673971806'],
          hasReleaseDate: true,
          hasArtwork: true,
        }),
        row('solo', 'Seaside Heights', {
          appleAlbumIds: ['1503062729'],
        }),
      ]
    );
    expect(picks.map(p => [p.album.id, p.releaseId])).toEqual([
      ['1503062729', 'solo'],
    ]);
  });

  it('does not attach a later edition to a lone complete title conflict', () => {
    expect(
      selectIncompleteAppleMatches(
        [
          album('1503062729', 'Seaside Heights - Single', {
            trackCount: 1,
            releaseDate: '2020-03-20',
          }),
        ],
        [
          row('collab', 'Seaside Heights', {
            appleAlbumIds: ['1673971806'],
            hasReleaseDate: true,
            hasArtwork: true,
          }),
        ]
      )
    ).toEqual([]);
  });

  it('still completes an exact-ID stub after an earlier title-only album for the same title', () => {
    const picks = selectIncompleteAppleMatches(
      [
        album('title-only-first', 'Seaside Heights - Single', {
          trackCount: 1,
        }),
        album('1503062729', 'Seaside Heights - Single', {
          trackCount: 1,
        }),
      ],
      [
        row('stub-title', 'Seaside Heights'),
        row('solo', 'Seaside Heights', {
          appleAlbumIds: ['1503062729'],
        }),
      ]
    );
    expect(picks.map(p => [p.album.id, p.releaseId])).toEqual([
      ['title-only-first', 'stub-title'],
      ['1503062729', 'solo'],
    ]);
  });
});
