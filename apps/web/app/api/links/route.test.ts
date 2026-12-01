import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FREE_LINKS_PER_MONTH,
  type LinkProvider,
} from '@/lib/smart-link-mvp/contract';
import type {
  CanonicalRelease,
  NewStoredLink,
  SmartLinkStore,
} from '@/lib/smart-link-mvp/types';

const state = vi.hoisted(() => {
  const rows: NewStoredLink[] = [];
  let canonical: CanonicalRelease | null = null;
  const used = (hash: string, month: Date) =>
    rows.filter(
      row =>
        row.anonymousSubjectHash === hash &&
        row.anonymousMonth?.getTime() === month.getTime()
    ).length;
  const store: SmartLinkStore = {
    async findByIsrc(isrc) {
      return rows.find(row => row.isrc === isrc) ?? null;
    },
    async findByProviderKey(providerKey) {
      return rows.find(row => row.providerKey === providerKey) ?? null;
    },
    async findCanonical() {
      return canonical;
    },
    async countAnonymousInMonth(subjectHash, month) {
      return used(subjectHash, month);
    },
    async insertWithQuota(row) {
      if (
        rows.some(
          existing =>
            existing.code === row.code ||
            (row.isrc !== null && existing.isrc === row.isrc) ||
            (row.providerKey !== null &&
              existing.providerKey === row.providerKey)
        )
      ) {
        return 'conflict';
      }
      if (row.anonymousSubjectHash) {
        if (!row.anonymousMonth) throw new Error('Missing quota month');
        if (used(row.anonymousSubjectHash, row.anonymousMonth) >= 3) {
          return 'conflict';
        }
      }
      rows.push(row);
      return row;
    },
  };
  return {
    rows,
    store,
    setCanonical(value: CanonicalRelease | null) {
      canonical = value;
    },
    reset() {
      rows.length = 0;
      canonical = null;
    },
    resolveCalls: 0,
    limit: vi.fn(),
  };
});

vi.mock('server-only', () => ({}));

vi.mock('@/lib/smart-link-mvp/store', () => ({
  createSmartLinkStore: () => state.store,
  findSmartLinkByCode: async (code: string) =>
    state.rows.find(row => row.code === code) ?? null,
  recordSmartLinkClick: async () => undefined,
}));

vi.mock('@/lib/smart-link-mvp/resolve', () => ({
  createSmartLinkResolver: () => ({
    async resolveTrackUrl(url: string) {
      state.resolveCalls += 1;
      return {
        ok: true,
        value: {
          title: 'Creep',
          artist: 'Radiohead',
          artworkUrl: null,
          isrc: 'GBAYE9200070',
          upc: null,
          providerKey: 'spotify:70LcF31zb1H0PyJoS1Sx1r',
          providers: [
            { key: 'spotify', label: 'Spotify', url },
            {
              key: 'apple_music',
              label: 'Apple Music',
              url: 'https://music.apple.com/us/song/creep/1679849823',
            },
          ] satisfies LinkProvider[],
        },
      };
    },
    async resolveIsrc() {
      state.resolveCalls += 1;
      return { ok: false, code: 'NOT_FOUND', retryable: false };
    },
    async searchTracks() {
      state.resolveCalls += 1;
      return { ok: true, value: [] };
    },
    async resolveArtist() {
      state.resolveCalls += 1;
      return { ok: false, code: 'NOT_FOUND', retryable: false };
    },
  }),
}));

vi.mock('@/lib/rate-limit', () => ({
  publicArtistApiLimiter: {
    limit: (...args: unknown[]) => state.limit(...args),
  },
  getClientIP: () => '192.0.2.10',
  createRateLimitHeaders: () => ({ 'X-RateLimit-Remaining': '99' }),
}));

vi.mock('@/lib/auth/cached', () => ({
  getOptionalAuth: async () => ({
    userId: null,
    sessionId: null,
    orgId: null,
  }),
}));

import { GET, POST } from './route';

const TRACK = 'https://open.spotify.com/track/70LcF31zb1H0PyJoS1Sx1r';

function post(body: unknown) {
  return POST(
    new NextRequest('https://jov.ie/api/links', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  );
}

function get() {
  return GET(new NextRequest('https://jov.ie/api/links'));
}

describe('POST /api/links', () => {
  beforeEach(() => {
    state.reset();
    state.resolveCalls = 0;
    state.limit.mockResolvedValue({
      success: true,
      unavailable: false,
      limit: 100,
      remaining: 99,
      reset: new Date(Date.now() + 60_000),
    });
    process.env.FEATURE_SMART_LINK_MVP = 'true';
  });

  afterEach(() => {
    delete process.env.FEATURE_SMART_LINK_MVP;
    vi.clearAllMocks();
  });

  it('404s while the flag is off and does not resolve', async () => {
    delete process.env.FEATURE_SMART_LINK_MVP;
    const response = await post({ query: TRACK });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      status: 'error',
      code: 'FEATURE_DISABLED',
    });
    expect(state.resolveCalls).toBe(0);
    expect((await get()).status).toBe(404);
  });

  it('rate limits before resolving', async () => {
    state.limit.mockResolvedValue({
      success: false,
      unavailable: false,
      limit: 100,
      remaining: 0,
      reset: new Date(Date.now() + 60_000),
    });
    const response = await post({ query: TRACK });
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ code: 'RATE_LIMITED' });
    expect(state.resolveCalls).toBe(0);
  });

  it('creates one link and reuses it on the same recording', async () => {
    const created = await post({ query: TRACK });
    expect(created.status).toBe(200);
    const first = (await created.json()) as {
      status: string;
      shortUrl: string;
      claimed: boolean;
      claimUrl: string;
      providers?: Array<{ key: string }>;
    };
    expect(first.status).toBe('created');
    expect(first.shortUrl).toMatch(/^https?:\/\/.+\/l\/[a-z2-9]{8}$/);
    expect(first.claimed).toBe(false);
    expect(first.claimUrl).toBe(`${first.shortUrl}/claim`);
    expect(first.providers?.map(provider => provider.key)).toEqual([
      'spotify',
      'apple_music',
    ]);
    expect(state.resolveCalls).toBe(1);
    expect(state.rows).toHaveLength(1);

    const again = await post({ query: TRACK });
    const second = (await again.json()) as { status: string; shortUrl: string };
    expect(second.status).toBe('existing');
    expect(second.shortUrl).toBe(first.shortUrl);
    expect(state.resolveCalls).toBe(1);
    expect(state.rows).toHaveLength(1);
    expect(FREE_LINKS_PER_MONTH).toBe(3);
    expect((await get()).status).toBe(405);
  });
});
