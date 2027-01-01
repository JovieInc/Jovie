import { describe, expect, it } from 'vitest';
import {
  buildSongBio,
  type SongBioRelease,
  withSongBio,
} from '@/lib/profile/song-bio';
import type { Artist } from '@/types/db';

const now = new Date('2026-12-27T00:00:00Z');
const artistName = 'Low Harbour';

function release(
  title: string,
  releaseType: string,
  releaseDate: string | null,
  artistNames: string[] = [artistName]
): SongBioRelease {
  return { title, releaseType, releaseDate, artistNames };
}

const album = release('Tin Weather', 'album', '2019-03-01');
const ep = release('Night Bus Home', 'ep', '2024-05-01');
const single = release('Paper Boats', 'single', '2026-02-01');

const build = (releases: SongBioRelease[], name = artistName) =>
  buildSongBio({ artistName: name, releases, now });

describe('buildSongBio', () => {
  it('names the two newest records and the newest single', () => {
    expect(build([album, single, ep])).toBe(
      'Low Harbour’s records include Tin Weather, Night Bus Home and the 2026 single Paper Boats.'
    );
  });

  it('names one collaborator and leaves out a longer credit', () => {
    const withOne = release('Paper Boats', 'single', '2026-02-01', [
      artistName,
      'Ada Moss',
    ]);
    const withTwo = release('Paper Boats', 'single', '2026-02-01', [
      artistName,
      'Ada Moss',
      'Ruben Vale',
    ]);
    expect(build([album, withOne])).toContain('single Paper Boats with Ada');
    expect(build([album, withTwo])).toMatch(/single Paper Boats\.$/);
  });

  it('says nothing with fewer than two own releases', () => {
    expect(build([])).toBeNull();
    expect(build([single])).toBeNull();
    expect(build([album])).toBeNull();
  });

  it('lists singles when there are no records', () => {
    expect(build([single, release('Glasshouse', 'single', '2022-01-01')])).toBe(
      'Low Harbour’s singles include Glasshouse and Paper Boats.'
    );
  });

  it.each([
    ['an unreleased song', release('Soon', 'album', '2027-01-29')],
    ['no date', release('Someday', 'album', null)],
    [
      'a guest spot',
      release('Theirs', 'album', '2026-01-01', ['Other', artistName]),
    ],
    ['a compilation', release('Hits', 'compilation', '2026-01-01')],
    ['a music video', release('Clip', 'music_video', '2026-01-01')],
    ['remixes', release('Tin Weather (Remixes)', 'album', '2026-01-01')],
    ['a live set', release('Live at the Dock', 'album', '2026-01-01')],
    ['a DJ mix', release('Harbour Sounds (DJ Mix)', 'album', '2026-01-01')],
    ['a holiday single', release('Christmas Dock', 'single', '2026-11-01')],
    [
      'a reissue with a new date',
      release('Tin Weather (10 Year Anniversary)', 'album', '2026-01-01'),
    ],
    ['a self-titled record', release('Low Harbour', 'album', '2026-01-01')],
  ])('leaves out %s', (_label, extra) => {
    expect(build([extra, album, ep])).toBe(
      'Low Harbour’s records include Tin Weather and Night Bus Home.'
    );
  });

  it('cleans version tags and counts each title once', () => {
    expect(
      build([
        release('Night Bus Home (Deluxe Edition)', 'album', '2024-11-01'),
        ep,
        release('Tin Weather - EP', 'ep', '2019-03-01'),
        release('Paper Boats (feat. Ada Moss)', 'single', '2026-02-01'),
      ])
    ).toBe(
      'Low Harbour’s records include Tin Weather, Night Bus Home and the 2026 single Paper Boats.'
    );
  });

  it('keeps an old single and its year out', () => {
    expect(
      build([album, ep, release('Early', 'single', '2016-01-01')])
    ).not.toContain('Early');
  });

  it('never claims a genre, a place, a rank, a count or a pronoun', () => {
    expect(build([album, ep, single])).not.toMatch(
      /\b(first|debut|latest|newest|based|born|makes|acclaimed|he|she|his|her|two|three)\b/i
    );
  });

  it('handles names that end in s or a full stop', () => {
    expect(
      build(
        [
          release('A', 'album', '2020-01-01', ['Glass Owls']),
          release('B', 'album', '2021-01-01', ['Glass Owls']),
        ],
        'Glass Owls'
      )
    ).toBe('Glass Owls’ records include A and B.');
    expect(
      build([
        album,
        release('Paper Boats', 'single', '2026-01-01', [artistName, 'TIM.']),
      ])
    ).toMatch(/with TIM\.$/);
  });
});

describe('withSongBio', () => {
  const artist = { id: 'a', name: artistName } as Artist;
  const releases = [album, ep];

  it('fills a claimed page whose bio was never written', () => {
    expect(
      withSongBio(artist, { isClaimed: true, savedBio: null, releases, now })
        .song_bio
    ).toContain('Tin Weather');
  });

  it.each([
    ['the artist wrote one', { isClaimed: true, savedBio: 'Mine.' }],
    ['the artist emptied it', { isClaimed: true, savedBio: '' }],
    ['nobody claimed the page', { isClaimed: false, savedBio: null }],
  ])('stays out when %s', (_label, state) => {
    expect(withSongBio(artist, { ...state, releases, now })).toBe(artist);
  });
});
