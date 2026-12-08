import { describe, expect, it } from 'vitest';

import {
  canonicalRequestParts,
  cassetteFileName,
  cassetteKey,
  providerForUrl,
} from './cassette-key';

describe('cassette keys', () => {
  it('maps a host to its provider segment', () => {
    expect(providerForUrl('https://open.spotify.com/track/x')).toBe('spotify');
    expect(providerForUrl('https://api.spotify.com/v1/search')).toBe('spotify');
    expect(providerForUrl('https://itunes.apple.com/lookup')).toBe('apple');
    expect(providerForUrl('https://music.apple.com/us/song/1')).toBe('apple');
    expect(providerForUrl('https://api.deezer.com/search')).toBe('deezer');
    expect(providerForUrl('https://musicbrainz.org/ws/2/isrc/X')).toBe(
      'musicbrainz'
    );
    expect(providerForUrl('https://example.test/a')).toBe('host:example.test');
    expect(providerForUrl('not a url')).toBe('host:invalid');
  });

  it('is stable across query order and volatile parameters', () => {
    const left = cassetteKey({
      url: 'https://itunes.apple.com/lookup?isrc=USRC17607839&country=us&entity=song',
    });
    const right = cassetteKey({
      url: 'https://itunes.apple.com/lookup?entity=song&si=tracking&country=us&isrc=USRC17607839&uo=4',
    });
    expect(left).toBe(right);
    expect(left).toMatch(/^v1:apple:sha256:[0-9a-f]{64}$/);
  });

  it('never normalizes identity-bearing parameters away', () => {
    const us = cassetteKey({
      url: 'https://itunes.apple.com/lookup?isrc=X&country=us',
    });
    const gb = cassetteKey({
      url: 'https://itunes.apple.com/lookup?isrc=X&country=gb',
    });
    expect(us).not.toBe(gb);
  });

  it('treats the method and body as request identity', () => {
    const get = cassetteKey({ url: 'https://accounts.spotify.com/api/token' });
    const post = cassetteKey({
      url: 'https://accounts.spotify.com/api/token',
      method: 'POST',
      body: 'grant_type=client_credentials',
    });
    const other = cassetteKey({
      url: 'https://accounts.spotify.com/api/token',
      method: 'POST',
      body: 'grant_type=other',
    });
    expect(get).not.toBe(post);
    expect(post).not.toBe(other);
    expect(
      canonicalRequestParts({ url: 'https://a.test/x', method: 'post' }).method
    ).toBe('POST');
  });

  it('exposes a file name derived from the key', () => {
    const key = cassetteKey({ url: 'https://api.deezer.com/track/isrc:ABC' });
    expect(cassetteFileName(key)).toMatch(/^deezer__[0-9a-f]{12}$/);
    expect(() => cassetteFileName('bogus')).toThrow(/unexpected shape/);
  });

  it('rejects a relative URL with an actionable error', () => {
    expect(() => cassetteKey({ url: '/api/links' })).toThrow(/absolute URL/);
  });
});
