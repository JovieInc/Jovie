import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  resolveApiBaseUrl,
  reviewedSpotifyArtistHandoffUrl,
  spotifyArtistHandoffUrl,
} from './sidepanel-access';

function setOverride(override?: unknown) {
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: async () =>
          override === undefined ? {} : { apiBaseUrl: override },
      },
    },
  });
}

afterEach(() => vi.unstubAllGlobals());

it('refuses a capture for a different artist than the active tab', () => {
  const artistId = '6M2wZ9GZgrQXHCFfjv46we';
  expect(
    reviewedSpotifyArtistHandoffUrl(
      {
        artistId,
        artistUrl: `https://open.spotify.com/artist/${artistId}`,
        artistName: 'Artist',
        hasProfile: false,
      },
      'https://open.spotify.com/artist/0000000000000000000000',
      'https://jov.ie'
    )
  ).toBeNull();
});

describe('extension API origins', () => {
  it.each([
    'https://jov.ie',
    'https://staging.jov.ie',
    'http://localhost:3000',
    'http://127.0.0.1:4000',
  ])('accepts %s from storage or an active tab', async origin => {
    setOverride(`${origin}/`);
    expect(await resolveApiBaseUrl('https://workstation.awal.com')).toBe(
      origin
    );
    setOverride();
    expect(await resolveApiBaseUrl(`${origin}/sign-in?next=%2Fstart`)).toBe(
      origin
    );
  });

  it.each([
    'https://evil.example',
    'https://jov.ie.evil.example',
    'https://app.jov.ie',
    'https://random.staging.jov.ie',
    'https://staging.jov.ie:3000',
    'http://staging.jov.ie',
    'https://staging.jov.ie@evil.example',
    'http://localhost',
    'https://localhost:3000',
    'http://localhost.evil.example:3000',
    'http://127.1:3000',
    'http://[::1]:3000',
    'blob:https://staging.jov.ie/id',
    'javascript:alert(1)',
    '//staging.jov.ie',
  ])('falls back to production for an untrusted origin: %s', async value => {
    setOverride(value);
    expect(await resolveApiBaseUrl('https://staging.jov.ie/sign-in')).toBe(
      'https://jov.ie'
    );
    setOverride();
    expect(await resolveApiBaseUrl(value)).toBe('https://jov.ie');
    expect(
      spotifyArtistHandoffUrl(
        value,
        'https://open.spotify.com/artist/6M2wZ9GZgrQXHCFfjv46we',
        'Artist'
      )
    ).toBeNull();
  });

  it('rejects supplied credentials even for an allowed host', async () => {
    const url = new URL('https://staging.jov.ie');
    url.username = 'fixture-user';
    url.password = 'fixture-password';
    setOverride(url.href);
    expect(await resolveApiBaseUrl(null)).toBe('https://jov.ie');
    setOverride();
    expect(await resolveApiBaseUrl(url.href)).toBe('https://jov.ie');
  });

  it.each(['/sign-in', '?redirect=https://evil.example', '#fragment'])(
    'rejects an override with non-origin URL components: %s',
    async part => {
      setOverride(`https://staging.jov.ie${part}`);
      expect(await resolveApiBaseUrl(null)).toBe('https://jov.ie');
    }
  );

  it('uses production for a non-string override', async () => {
    setOverride({ origin: 'https://staging.jov.ie' });
    expect(await resolveApiBaseUrl(null)).toBe('https://jov.ie');
  });
});
