import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockAuth = vi.hoisted(() => vi.fn());
const mockSpotifySearchApiLimiterLimit = vi.hoisted(() => vi.fn());
const mockCreateRateLimitHeaders = vi.hoisted(() => vi.fn());

const mockIsSpotifyAvailable = vi.hoisted(() => vi.fn());
const mockSearchArtists = vi.hoisted(() => vi.fn());
const mockGetAlphabetResults = vi.hoisted(() => vi.fn());
const mockCacheQuery = vi.hoisted(() => vi.fn());
const mockApplyVipBoost = vi.hoisted(() => vi.fn());
const mockApplyVipBoostWithMeta = vi.hoisted(() => vi.fn());
const mockAnnotateClaimedStatus = vi.hoisted(() => vi.fn());
const mockAnnotateClaimedStatusForCurrentUser = vi.hoisted(() => vi.fn());
const mockAnnotateClaimedStatusWithMeta = vi.hoisted(() => vi.fn());
const mockBoostClaimedArtists = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: mockAuth,
  getOptionalAuth: mockAuth,
  getCachedSessionTokenAuth: mockAuth,
}));

vi.mock('@/lib/spotify', () => ({
  buildSpotifyArtistUrl: (artistId: string) =>
    `https://open.spotify.com/artist/${artistId}`,
  isSpotifyAvailable: mockIsSpotifyAvailable,
  spotifyClient: {
    searchArtists: mockSearchArtists,
  },
}));

vi.mock('@/lib/spotify/circuit-breaker', () => ({
  CircuitOpenError: class CircuitOpenError extends Error {
    stats = {};
  },
}));

vi.mock('@/app/api/spotify/search/helpers', () => ({
  applyVipBoost: mockApplyVipBoost,
  applyVipBoostWithMeta: mockApplyVipBoostWithMeta,
  boostClaimedArtists: mockBoostClaimedArtists,
  parseLimit: vi.fn(
    (_param: string | null, defaultVal: number, _max: number) => defaultVal
  ),
  annotateClaimedStatus: mockAnnotateClaimedStatus,
  annotateClaimedStatusForCurrentUser: mockAnnotateClaimedStatusForCurrentUser,
  annotateClaimedStatusWithMeta: mockAnnotateClaimedStatusWithMeta,
}));

vi.mock('@/lib/spotify/alphabet-cache', () => ({
  getAlphabetResults: mockGetAlphabetResults,
}));

vi.mock('@/lib/db/cache', () => ({
  cacheQuery: mockCacheQuery,
}));

vi.mock('@/lib/rate-limit', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/rate-limit')>();
  return {
    ...actual,
    getClientIP: vi.fn().mockReturnValue('127.0.0.1'),
    createRateLimitHeaders: mockCreateRateLimitHeaders,
    spotifySearchApiLimiter: {
      limit: mockSpotifySearchApiLimiterLimit,
    },
  };
});

import { GET, type SpotifyArtistResult } from '@/app/api/spotify/search/route';

describe('GET /api/spotify/search', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ userId: null });
    mockCreateRateLimitHeaders.mockReturnValue({
      'X-RateLimit-Limit': '30',
      'X-RateLimit-Remaining': '29',
    });
    mockSpotifySearchApiLimiterLimit.mockResolvedValue({
      success: true,
      limit: 30,
      remaining: 29,
      reset: new Date(Date.now() + 60_000),
    });
    mockIsSpotifyAvailable.mockReturnValue(true);
    mockCacheQuery.mockImplementation(
      async (_key: string, queryFn: () => Promise<unknown>) => queryFn()
    );
    mockGetAlphabetResults.mockResolvedValue(null);
    mockAnnotateClaimedStatus.mockImplementation((results: unknown[]) =>
      Promise.resolve(results)
    );
    mockAnnotateClaimedStatusForCurrentUser.mockImplementation(
      (results: unknown[]) => Promise.resolve(results)
    );
    mockAnnotateClaimedStatusWithMeta.mockImplementation((results: unknown[]) =>
      Promise.resolve({ degraded: false, results })
    );
    mockBoostClaimedArtists.mockImplementation((results: unknown[]) => results);
    mockApplyVipBoost.mockImplementation((results: unknown[]) =>
      Promise.resolve(results)
    );
    mockApplyVipBoostWithMeta.mockImplementation((results: unknown[]) =>
      Promise.resolve({ degraded: false, results })
    );
  });

  it('returns 400 when query is missing', async () => {
    const response = await GET(
      new NextRequest('http://localhost/api/spotify/search')
    );
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.code).toBe('INVALID_QUERY');
  });

  it('returns 429 when rate limit is exceeded', async () => {
    mockSpotifySearchApiLimiterLimit.mockResolvedValue({
      success: false,
      limit: 30,
      remaining: 0,
      reset: new Date(Date.now() + 60_000),
    });
    mockCreateRateLimitHeaders.mockReturnValue({
      'X-RateLimit-Limit': '30',
      'X-RateLimit-Remaining': '0',
    });

    const response = await GET(
      new NextRequest('http://localhost/api/spotify/search?q=artist')
    );

    expect(response.status).toBe(429);
    expect(response.headers.get('X-RateLimit-Limit')).toBe('30');
    expect(response.headers.get('X-RateLimit-Remaining')).toBe('0');
  });

  it('returns empty array for single-letter query with no alphabet cache', async () => {
    const response = await GET(
      new NextRequest('http://localhost/api/spotify/search?q=a')
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual([]);
  });

  it('returns alphabet cache results for single-letter query', async () => {
    const cachedResults = [
      {
        id: 'adele_id',
        name: 'Adele',
        url: 'https://open.spotify.com/artist/adele_id',
        popularity: 90,
        followers: 50000000,
      },
    ];
    mockGetAlphabetResults.mockResolvedValue(cachedResults);

    const response = await GET(
      new NextRequest('http://localhost/api/spotify/search?q=a')
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual(cachedResults);
    expect(mockGetAlphabetResults).toHaveBeenCalledWith('a');
    expect(mockSearchArtists).not.toHaveBeenCalled();
  });

  it('returns 503 when Spotify is unavailable', async () => {
    mockIsSpotifyAvailable.mockReturnValue(false);

    const response = await GET(
      new NextRequest('http://localhost/api/spotify/search?q=artist')
    );
    const data = await response.json();

    expect(response.status).toBe(503);
    expect(data.code).toBe('UNAVAILABLE');
  });

  it('returns search results for multi-character query', async () => {
    mockSearchArtists.mockResolvedValue([
      {
        spotifyId: 'artist_1',
        name: 'Artist One',
        imageUrl: null,
        popularity: 42,
        followerCount: 1234,
      },
    ]);

    const response = await GET(
      new NextRequest('http://localhost/api/spotify/search?q=artist')
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data[0]).toMatchObject({
      id: 'artist_1',
      name: 'Artist One',
      popularity: 42,
      followers: 1234,
    });
  });

  it('gives Spotify a short budget so a visitor is never left waiting (JOV-16140)', async () => {
    mockSearchArtists.mockRejectedValue(new Error('Spotify did not answer'));

    const response = await GET(
      new NextRequest('http://localhost/api/spotify/search?q=artist')
    );

    expect(response.status).toBe(500);
    const options = mockSearchArtists.mock.calls[0]?.[3] as
      | RequestInit
      | undefined;
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });

  it('uses cacheQuery for multi-character searches', async () => {
    mockSearchArtists.mockResolvedValue([]);

    await GET(new NextRequest('http://localhost/api/spotify/search?q=test'));

    expect(mockCacheQuery).toHaveBeenCalledTimes(1);
    expect(mockCacheQuery).toHaveBeenCalledWith(
      'spotify:search:test:5',
      expect.any(Function),
      { ttlSeconds: 300, useRedis: true }
    );
  });

  it('allows VIP injection when the filtered result set is empty', async () => {
    mockSearchArtists.mockResolvedValue([]);
    mockApplyVipBoostWithMeta.mockResolvedValue({
      degraded: false,
      results: [
        {
          id: 'vip-id',
          name: 'VIP Artist',
          url: 'https://open.spotify.com/artist/vip-id',
          followers: 1234,
          popularity: 88,
        },
      ],
    });

    const response = await GET(
      new NextRequest('http://localhost/api/spotify/search?q=vip%20artist')
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toHaveLength(1);
    expect(data[0].id).toBe('vip-id');
    expect(mockApplyVipBoostWithMeta).toHaveBeenCalledWith([], 'vip artist', 5);
  });

  it('returns degraded enrichment results gracefully when enrichment falls back', async () => {
    mockSearchArtists.mockResolvedValue([
      {
        spotifyId: 'artist_1',
        name: 'Artist One',
        imageUrl: null,
        popularity: 42,
        followerCount: 1234,
      },
    ]);
    mockAnnotateClaimedStatusWithMeta.mockResolvedValue({
      degraded: true,
      results: [
        {
          id: 'artist_1',
          name: 'Artist One',
          url: 'https://open.spotify.com/artist/artist_1',
          followers: 1234,
          popularity: 42,
        },
      ],
    });
    mockApplyVipBoostWithMeta.mockResolvedValue({
      degraded: false,
      results: [
        {
          id: 'artist_1',
          name: 'Artist One',
          url: 'https://open.spotify.com/artist/artist_1',
          followers: 1234,
          popularity: 42,
        },
      ],
    });

    const response = await GET(
      new NextRequest('http://localhost/api/spotify/search?q=artist')
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data[0].id).toBe('artist_1');
    expect(mockCacheQuery).toHaveBeenCalledWith(
      'spotify:search:artist:5',
      expect.any(Function),
      { ttlSeconds: 300, useRedis: true }
    );
  });

  it('rechecks Jovie annotations after a warm provider search without invalidation', async () => {
    const cache = new Map<string, unknown>();
    mockCacheQuery.mockImplementation(
      async (key: string, load: () => Promise<unknown>) => {
        if (!cache.has(key)) cache.set(key, await load());
        return cache.get(key);
      }
    );
    mockSearchArtists.mockResolvedValue([
      {
        spotifyId: 'provider-id',
        name: 'Provider Artist',
        followerCount: 12,
        popularity: 3,
      },
    ]);
    mockAnnotateClaimedStatusWithMeta
      .mockImplementationOnce(async (results: SpotifyArtistResult[]) => ({
        degraded: false,
        results: results.map(result => ({
          ...result,
          isClaimed: true,
        })),
      }))
      .mockImplementationOnce(async (results: unknown[]) => ({
        degraded: false,
        results,
      }));
    const request = () =>
      new NextRequest('http://localhost/api/spotify/search?q=provider');
    const first = await GET(request());
    expect((await first.json())[0].isClaimed).toBe(true);
    const second = await GET(request());
    expect((await second.json())[0].isClaimed).toBeUndefined();
    expect(second.headers.get('Cache-Control')).toContain('no-store');
    expect(mockSearchArtists).toHaveBeenCalledTimes(1);
    expect(mockAnnotateClaimedStatusWithMeta).toHaveBeenCalledTimes(2);
  });

  it('uses user key when authenticated and IP key when anonymous', async () => {
    mockAuth.mockResolvedValueOnce({ userId: 'user_123' });

    await GET(new NextRequest('http://localhost/api/spotify/search?q=artist'));
    await GET(new NextRequest('http://localhost/api/spotify/search?q=artist'));

    expect(mockSpotifySearchApiLimiterLimit).toHaveBeenNthCalledWith(
      1,
      'user:user_123'
    );
    expect(mockSpotifySearchApiLimiterLimit).toHaveBeenNthCalledWith(
      2,
      'ip:127.0.0.1'
    );
  });

  it('annotates caller-owned profiles after shared response enrichment', async () => {
    const results = [
      {
        id: 'artist_1',
        name: 'Artist One',
        url: 'https://open.spotify.com/artist/artist_1',
        popularity: 42,
      },
    ];
    mockAuth.mockResolvedValue({ userId: 'user_123' });
    mockSearchArtists.mockResolvedValue([
      {
        spotifyId: 'artist_1',
        name: 'Artist One',
        imageUrl: null,
        popularity: 42,
        followerCount: 1234,
      },
    ]);
    mockAnnotateClaimedStatusForCurrentUser.mockResolvedValue([
      { ...results[0], isClaimed: true, isClaimedByCurrentUser: true },
    ]);

    const response = await GET(
      new NextRequest('http://localhost/api/spotify/search?q=artist')
    );

    expect(response.status).toBe(200);
    expect(mockAnnotateClaimedStatusForCurrentUser).toHaveBeenCalledWith(
      expect.any(Array),
      'user_123'
    );
    expect(await response.json()).toEqual([
      { ...results[0], isClaimed: true, isClaimedByCurrentUser: true },
    ]);
  });

  it('falls back to IP rate limiting when auth lookup is temporarily unavailable', async () => {
    mockAuth.mockRejectedValueOnce(new Error('auth middleware initializing'));
    mockSearchArtists.mockResolvedValue([]);

    const response = await GET(
      new NextRequest('http://localhost/api/spotify/search?q=artist')
    );

    expect(response.status).toBe(200);
    expect(mockSpotifySearchApiLimiterLimit).toHaveBeenCalledWith(
      'ip:127.0.0.1'
    );
  });
});
