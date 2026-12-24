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

import { lookupMusicBrainzRecordingsByUrl } from './musicbrainz-recording-url';

const APPLE = 'https://music.apple.com/us/album/1559885420?i=1559885421';
const RECORDING = '8f3471b5-7e6a-48da-86a9-c1c07a0f47ae';
const OTHER = '8ac57f9f-0188-450a-b177-db336e5c2870';
const ARTIST = '09d4a85c-4916-4b4e-bc96-c4cfcf371046';

describe('MusicBrainz recording URL lookup', () => {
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

  it('reads one recording ISRC from an Apple URL and abstains when several recordings match', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        Response.json({
          urls: [
            {
              resource: APPLE,
              relations: [
                { recording: { id: RECORDING } },
                { ended: true, recording: { id: OTHER } },
              ],
            },
          ],
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          id: RECORDING,
          title: 'Never Gonna Give You Up',
          isrcs: ['gbarl9300135'],
          'artist-credit': [{ name: 'Rick Astley' }],
        })
      );

    await expect(lookupMusicBrainzRecordingsByUrl(APPLE)).resolves.toEqual([
      {
        id: RECORDING,
        title: 'Never Gonna Give You Up',
        artist: 'Rick Astley',
        isrcs: ['GBARL9300135'],
      },
    ]);

    vi.mocked(fetch).mockResolvedValue(
      Response.json({
        resource: APPLE,
        relations: [
          { recording: { id: RECORDING } },
          { recording: { id: OTHER } },
        ],
      })
    );
    await expect(lookupMusicBrainzRecordingsByUrl(APPLE)).resolves.toEqual([]);
  });

  it('keeps the artist id already on the credit without asking for aliases', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        Response.json({
          urls: [
            {
              resource: APPLE,
              relations: [{ recording: { id: RECORDING } }],
            },
          ],
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          id: RECORDING,
          title: 'Never Gonna Give You Up',
          isrcs: ['GBARL9300135'],
          'artist-credit': [
            {
              name: 'Rick Astley',
              artist: { id: ARTIST.toUpperCase(), name: 'Rick Astley' },
            },
          ],
        })
      );

    await expect(lookupMusicBrainzRecordingsByUrl(APPLE)).resolves.toEqual([
      {
        id: RECORDING,
        title: 'Never Gonna Give You Up',
        artist: 'Rick Astley',
        artistId: ARTIST,
        isrcs: ['GBARL9300135'],
      },
    ]);
    const detail = String(vi.mocked(fetch).mock.calls[1]?.[0]);
    expect(detail).toContain('/recording/');
    expect(detail).toContain('inc=artist-credits+isrcs');
    expect(detail).not.toContain('aliases');
  });

  it('asks MusicBrainz for the indexed YouTube and Tidal URL forms', async () => {
    vi.mocked(fetch).mockImplementation(
      async () => new Response('{"error":"Not Found"}', { status: 404 })
    );
    await lookupMusicBrainzRecordingsByUrl(
      'https://music.youtube.com/watch?v=dQw4w9WgXcQ'
    );
    const youtube = new URL(String(vi.mocked(fetch).mock.calls[0]?.[0]));
    expect(youtube.searchParams.getAll('resource')).toEqual([
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ',
    ]);

    vi.mocked(fetch).mockClear();
    await lookupMusicBrainzRecordingsByUrl('https://tidal.com/track/42');
    const tidal = new URL(String(vi.mocked(fetch).mock.calls[0]?.[0]));
    expect(tidal.searchParams.getAll('resource')).toEqual([
      'https://tidal.com/track/42',
      'https://tidal.com/browse/track/42',
      'https://listen.tidal.com/track/42',
    ]);
  });
});
