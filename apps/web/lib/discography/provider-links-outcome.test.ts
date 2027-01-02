import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@sentry/nextjs', () => ({ addBreadcrumb: vi.fn() }));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/spotify', () => ({
  buildSpotifyTrackUrl: (id: string) => `https://open.spotify.com/track/${id}`,
}));
vi.mock('@/lib/music-resolver/musicfetch-gate', () => ({
  isMusicResolverFamilyEnabled: () => true,
  musicfetchNetworkAllowed: () => false,
}));
vi.mock('@/lib/discography/musicfetch', () => ({
  isMusicfetchAvailable: () => false,
  lookupByIsrc: vi.fn(),
}));
vi.mock('@/lib/rate-limit', () => ({
  appleMusicLookupLimiter: { limit: async () => ({ success: true }) },
  deezerLookupLimiter: { limit: async () => ({ success: true }) },
}));

const spotify = vi.hoisted(() => ({
  requestJson: vi.fn(),
  isAvailable: vi.fn(),
}));
vi.mock('@/lib/spotify/client', () => ({
  spotifyClient: { requestJson: spotify.requestJson },
  isSpotifyAvailable: spotify.isAvailable,
}));

import { createProviderHealth } from '@/lib/music-resolver/provider-outcome';
import { resetProviderCachesForTests } from '@/lib/music-resolver/provider-read';
import {
  lookupAppleMusicByIsrc,
  lookupAppleMusicByIsrcOutcome,
  lookupDeezerByIsrcOutcome,
  lookupSpotifyByIsrcOutcome,
} from './provider-links';

function json(
  payload: unknown,
  status = 200,
  headers: Record<string, string> = {}
) {
  return Response.json(payload, { status, headers });
}

describe('ISRC lookups keep failures distinguishable from absence', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    resetProviderCachesForTests();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    spotify.requestJson.mockReset();
    spotify.isAvailable.mockReturnValue(true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetProviderCachesForTests();
  });

  it('bounds the Deezer leg with a timeout signal', async () => {
    fetchMock.mockResolvedValue(
      json({ id: 1, link: 'https://deezer.test/t/1' })
    );
    await lookupDeezerByIsrcOutcome('USABC1234567');
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('reports a Deezer quota refusal as a rate limit, not a missing track', async () => {
    fetchMock.mockResolvedValue(
      json({ error: { code: 4, type: 'Exception' } })
    );
    await expect(lookupDeezerByIsrcOutcome('USABC1234567')).resolves.toEqual({
      status: 'rate_limited',
      retryAfterMs: null,
    });
  });

  it.each([null, {}, { id: 123 }, { error: { code: 999 } }])(
    'marks an inconclusive Deezer reply as unchecked: %j',
    async reply => {
      const health = createProviderHealth();
      fetchMock.mockResolvedValue(json(reply));
      await expect(
        lookupDeezerByIsrcOutcome('USABC1234567', { health })
      ).resolves.toEqual({
        status: 'upstream_error',
        httpStatus: null,
      });
      expect(health.degradedProviders()).toEqual(['deezer']);
    }
  );

  it('reports Deezer SERVICE_BUSY as an upstream error', async () => {
    fetchMock.mockResolvedValue(
      json({ error: { code: 700, type: 'Exception' } })
    );
    await expect(lookupDeezerByIsrcOutcome('USABC1234567')).resolves.toEqual({
      status: 'upstream_error',
      httpStatus: null,
    });
  });

  it('treats an unknown Deezer DataException as absence', async () => {
    fetchMock.mockResolvedValue(
      json({ error: { code: 800, type: 'DataException' } })
    );
    await expect(lookupDeezerByIsrcOutcome('USABC1234567')).resolves.toEqual({
      status: 'not_found',
    });
  });

  it('keeps Deezer duration as milliseconds', async () => {
    fetchMock.mockResolvedValue(
      json({
        id: 1,
        link: 'https://www.deezer.com/track/1',
        title: 'Song',
        duration: 233,
        artist: { name: 'Artist' },
      })
    );
    await expect(
      lookupDeezerByIsrcOutcome('USABC1234567')
    ).resolves.toMatchObject({
      status: 'ok',
      value: { durationMs: 233_000, title: 'Song', artistName: 'Artist' },
    });
  });

  it('surfaces Retry-After on a Deezer 429', async () => {
    fetchMock.mockResolvedValue(json({}, 429, { 'retry-after': '20' }));
    const outcome = await lookupDeezerByIsrcOutcome('USABC1234567');
    expect(outcome).toEqual({ status: 'rate_limited', retryAfterMs: 20_000 });
  });

  it('never returns a match from a failed Apple read', async () => {
    fetchMock.mockResolvedValue(json({}, 500));
    await expect(
      lookupAppleMusicByIsrcOutcome('USABC1234567', { storefront: 'us' })
    ).resolves.toEqual({ status: 'upstream_error', httpStatus: 500 });
    await expect(
      lookupAppleMusicByIsrc('USABC1234567', { storefront: 'us' })
    ).resolves.toBeNull();
  });

  it('reports an Apple row as a typed match', async () => {
    fetchMock.mockResolvedValue(
      json({
        results: [
          {
            trackViewUrl: 'https://itunes.apple.com/us/album/x/1?uo=4',
            trackId: 1,
            trackName: 'Song',
            artistName: 'Artist',
          },
        ],
      })
    );
    const outcome = await lookupAppleMusicByIsrcOutcome('USABC1234567', {
      storefront: 'us',
    });
    expect(outcome).toMatchObject({
      status: 'ok',
      value: {
        url: 'https://music.apple.com/us/album/x/1?uo=4',
        trackName: 'Song',
        artistName: 'Artist',
      },
    });
  });

  it('propagates the abort signal instead of swallowing it', async () => {
    // A transport that only settles when its signal aborts, like a stalled
    // socket. `onabort` keeps this file free of DOM-only globals so it stays
    // selectable by the node test project.
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          const abort = () =>
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          const signal = init?.signal;
          if (!signal) return reject(new Error('no abort signal'));
          if (signal.aborted) return abort();
          signal.onabort = abort;
        })
    );
    const controller = new AbortController();
    const pending = lookupDeezerByIsrcOutcome('USABC1234567', {
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).resolves.toEqual({ status: 'aborted' });
  });

  it('carries the Spotify Retry-After off a rate-limited client error', async () => {
    spotify.requestJson.mockRejectedValue(
      Object.assign(new Error('rate limited'), { status: 429, retryAfter: 5 })
    );
    await expect(lookupSpotifyByIsrcOutcome('USABC1234567')).resolves.toEqual({
      status: 'rate_limited',
      retryAfterMs: 5_000,
    });
  });

  it('reports a Spotify outage as an upstream error', async () => {
    spotify.requestJson.mockRejectedValue(
      Object.assign(new Error('bad gateway'), { status: 502 })
    );
    await expect(lookupSpotifyByIsrcOutcome('USABC1234567')).resolves.toEqual({
      status: 'upstream_error',
      httpStatus: 502,
    });
  });

  it('records the provider answer on the supplied ledger', async () => {
    const health = createProviderHealth();
    fetchMock.mockResolvedValue(json({}, 503));
    await lookupDeezerByIsrcOutcome('USABC1234567', { health });
    expect(health.statuses()).toEqual({ deezer: 'upstream_error' });
    expect(health.degraded()).toBe(true);
  });
});
