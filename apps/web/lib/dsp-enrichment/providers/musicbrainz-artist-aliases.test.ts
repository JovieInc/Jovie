import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { mockExecute, mockLimit } = vi.hoisted(() => ({
  mockExecute: vi.fn((fn: () => Promise<unknown>) => fn()),
  mockLimit: vi.fn(),
}));

vi.mock('@/lib/rate-limit', () => ({
  musicBrainzLookupLimiter: { limit: mockLimit },
}));

vi.mock('@/lib/dsp-enrichment/circuit-breakers', () => ({
  musicBrainzCircuitBreaker: {
    execute: mockExecute,
    getState: vi.fn(() => 'CLOSED'),
    getStats: vi.fn(() => ({})),
  },
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { warn: vi.fn() },
}));

import {
  lookupMusicBrainzArtistNameAliases,
  musicBrainzNameAliases,
} from './musicbrainz-artist-aliases';

const ARTIST = '09d4a85c-4916-4b4e-bc96-c4cfcf371046';

describe('MusicBrainz artist name aliases', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockExecute.mockImplementation(fn => fn());
    mockLimit.mockResolvedValue({
      success: true,
      limit: 1,
      remaining: 1,
      reset: new Date(),
    });
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps published names and drops search hints, ended aliases, and untyped names', () => {
    expect(
      musicBrainzNameAliases({
        aliases: [
          { name: 'Kenshi Yonezu', type: 'Artist name' },
          { name: 'Yonezu Kenshi', type: 'Legal name' },
          { name: 'ハチ', type: 'Search hint' },
          { name: '米津 玄師', type: 'Artist name', ended: true },
          { name: 'Kenshi' },
          { name: '   ', type: 'Artist name' },
        ],
      })
    ).toEqual(['Kenshi Yonezu', 'Yonezu Kenshi']);
  });

  it('asks only for aliases and returns the published names', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({
        id: ARTIST,
        name: '米津玄師',
        aliases: [
          { name: 'Kenshi Yonezu', type: 'Artist name', primary: true },
          { name: 'kenshi yonezu', type: 'Search hint' },
        ],
      })
    );

    await expect(lookupMusicBrainzArtistNameAliases(ARTIST)).resolves.toEqual([
      'Kenshi Yonezu',
    ]);
    const requested = new URL(String(vi.mocked(fetch).mock.calls[0]?.[0]));
    expect(requested.pathname).toBe(`/ws/2/artist/${ARTIST}`);
    expect(requested.searchParams.get('inc')).toBe('aliases');
  });

  it('returns no aliases for a missing artist and does not invent a match', async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response('{"error":"Not Found"}', { status: 404 })
    );
    await expect(lookupMusicBrainzArtistNameAliases(ARTIST)).resolves.toEqual(
      []
    );
    await expect(
      lookupMusicBrainzArtistNameAliases('not-an-id')
    ).resolves.toEqual([]);
  });
});
