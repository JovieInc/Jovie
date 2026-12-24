import { describe, expect, it } from 'vitest';
import {
  normalizeIsrc,
  parseLinkQuery,
  providerKeyForUrl,
} from './parse-input';

const SPOTIFY_TRACK = 'https://open.spotify.com/track/70LcF31zb1H0PyJoS1Sx1r';
const SPOTIFY_ALBUM = 'https://open.spotify.com/album/004cO09qifdWIKgEoJaGeV';
const SPOTIFY_ARTIST = 'https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb';
const APPLE_ALBUM =
  'https://music.apple.com/us/album/motion-sickness/1256607808';
const DEEZER_ALBUM = 'https://www.deezer.com/album/384037361';

describe('parseLinkQuery', () => {
  it('classifies a streaming URL, an ISRC, and artist-track text', () => {
    expect(parseLinkQuery(SPOTIFY_TRACK)).toEqual({
      kind: 'track',
      source: 'url',
      url: SPOTIFY_TRACK,
      providerKey: 'spotify:70LcF31zb1H0PyJoS1Sx1r',
    });
    expect(parseLinkQuery('gb-aye-92-00070')).toEqual({
      kind: 'track',
      source: 'isrc',
      isrc: 'GBAYE9200070',
    });
    expect(parseLinkQuery('Radiohead - Creep')).toEqual({
      kind: 'track',
      source: 'text',
      query: 'Radiohead - Creep',
    });
    expect(normalizeIsrc('USRC17607839')).toBe('USRC17607839');
    expect(providerKeyForUrl(SPOTIFY_ARTIST)).toBe(
      'artist:spotify:4Z8W4fKeB5YxbusRsdQVPb'
    );
    expect(
      providerKeyForUrl(
        'https://music.apple.com/us/album/motion-sickness/1256607808?i=1256607810&uo=4'
      )
    ).toBe('apple_music:1256607810');
    expect(providerKeyForUrl('https://www.deezer.com/track/384037361')).toBe(
      'deezer:384037361'
    );
  });

  it('classifies UPCs and album URLs as album lookups', () => {
    expect(parseLinkQuery('5059460202801')).toEqual({
      kind: 'album',
      source: 'upc',
      upc: '5059460202801',
    });
    expect(parseLinkQuery('00602567247746')).toEqual({
      kind: 'album',
      source: 'upc',
      upc: '00602567247746',
    });
    expect(parseLinkQuery('12345678901234')).toEqual({
      kind: 'album',
      source: 'upc',
      upc: '12345678901234',
    });
    expect(parseLinkQuery(SPOTIFY_ALBUM)).toEqual({
      kind: 'album',
      source: 'url',
      url: SPOTIFY_ALBUM,
      providerKey: 'album:spotify:004cO09qifdWIKgEoJaGeV',
    });
    expect(parseLinkQuery(APPLE_ALBUM)).toEqual({
      kind: 'album',
      source: 'url',
      url: APPLE_ALBUM,
      providerKey: 'album:apple_music:1256607808',
    });
    expect(parseLinkQuery(DEEZER_ALBUM)).toEqual({
      kind: 'album',
      source: 'url',
      url: DEEZER_ALBUM,
      providerKey: 'album:deezer:384037361',
    });
    expect(parseLinkQuery(`${APPLE_ALBUM}?i=1256607810`)).toMatchObject({
      kind: 'track',
      providerKey: 'apple_music:1256607810',
    });
    expect(
      parseLinkQuery(
        'https://open.spotify.com/intl-de/album/004cO09qifdWIKgEoJaGeV'
      )
    ).toMatchObject({
      kind: 'album',
      providerKey: 'album:spotify:004cO09qifdWIKgEoJaGeV',
    });
    expect(
      parseLinkQuery(
        'https://open.spotify.com/intl-de/track/70LcF31zb1H0PyJoS1Sx1r'
      )
    ).toMatchObject({
      kind: 'track',
      providerKey: 'spotify:70LcF31zb1H0PyJoS1Sx1r',
    });
    expect(providerKeyForUrl(SPOTIFY_ALBUM)).toBe(
      'album:spotify:004cO09qifdWIKgEoJaGeV'
    );
    expect(parseLinkQuery(SPOTIFY_ALBUM, 'track').kind).toBe('invalid');
    expect(parseLinkQuery('5059460202801', 'artist').kind).toBe('invalid');
    expect(parseLinkQuery('5059460202801', 'track').kind).toBe('invalid');
  });

  it('rejects advertised DSP families it cannot verify', () => {
    for (const url of [
      'https://music.amazon.com/albums/B00XYZ',
      'https://soundcloud.com/artist/song',
      'https://artist.bandcamp.com/track/song',
      'https://open.spotify.com/playlist/004cO09qifdWIKgEoJaGeV',
      'https://deezer.page.link/abc',
      'https://open.spotify.com/track/too-short',
    ]) {
      expect(parseLinkQuery(url)).toEqual({
        kind: 'invalid',
        code: 'UNSUPPORTED_INPUT',
      });
    }
  });

  it('accepts a YouTube or Tidal track URL', () => {
    expect(
      parseLinkQuery('https://music.youtube.com/watch?v=dQw4w9WgXcQ')
    ).toMatchObject({
      kind: 'track',
      source: 'url',
      providerKey: 'youtube:dQw4w9WgXcQ',
    });
    expect(parseLinkQuery('https://youtu.be/dQw4w9WgXcQ')).toMatchObject({
      providerKey: 'youtube:dQw4w9WgXcQ',
    });
    expect(parseLinkQuery('https://tidal.com/browse/track/42')).toMatchObject({
      kind: 'track',
      source: 'url',
      providerKey: 'tidal:42',
    });
    expect(
      parseLinkQuery('https://www.youtube.com/playlist?list=abc').kind
    ).toBe('invalid');
  });

  it('treats a bare name as an artist and rejects a mismatched kind', () => {
    expect(parseLinkQuery('Radiohead')).toEqual({
      kind: 'artist',
      source: 'text',
      query: 'Radiohead',
    });
    expect(parseLinkQuery(SPOTIFY_ARTIST)).toMatchObject({
      kind: 'artist',
      source: 'url',
    });
    expect(parseLinkQuery(SPOTIFY_TRACK, 'artist').kind).toBe('invalid');
    expect(parseLinkQuery(SPOTIFY_ARTIST, 'track').kind).toBe('invalid');
    expect(
      parseLinkQuery('http://open.spotify.com/track/70LcF31zb1H0PyJoS1Sx1r')
        .kind
    ).toBe('invalid');
    expect(parseLinkQuery('javascript:alert(1)').kind).toBe('invalid');
    expect(parseLinkQuery('x'.repeat(301)).kind).toBe('invalid');
  });
});
