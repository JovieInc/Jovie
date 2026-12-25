import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const lookupMusicBrainzIsrcId = vi.hoisted(() => vi.fn());
const lookupMusicBrainzIsrcRecording = vi.hoisted(() => vi.fn());
const redisStore = vi.hoisted(() => new Map<string, unknown>());

vi.mock('@/lib/dsp-enrichment/providers/musicbrainz', () => ({
  lookupMusicBrainzIsrcId,
  lookupMusicBrainzIsrcRecording,
}));

vi.mock('@/lib/redis', () => ({
  getRedis: () => ({
    get: async (key: string) => redisStore.get(key) ?? null,
    set: async (key: string, value: unknown) => {
      redisStore.set(key, value);
    },
  }),
}));

import { MusicBrainzError } from '@/lib/dsp-enrichment/providers/musicbrainz-retry';
import { lookupIsrcUrlRels } from './isrc-url-rel-source';
import { musicBrainzIsrcCacheKey } from './musicbrainz-isrc-cache';

describe('lookupIsrcUrlRels', () => {
  const record = vi.fn();

  const now = 1_700_000_000_000;
  const retained = {
    mbid: '8d5ac86a-bca6-4e10-a915-f6807628a05e',
    relations: [
      { url: { resource: 'https://music.youtube.com/watch?v=cached' } },
    ],
    storedAt: now - 2 * 24 * 60 * 60 * 1000,
  };

  beforeEach(() => {
    lookupMusicBrainzIsrcId.mockReset();
    lookupMusicBrainzIsrcRecording.mockReset();
    record.mockReset();
    redisStore.clear();
  });

  it('returns the recording id and mapped url-rels from one read', async () => {
    lookupMusicBrainzIsrcId.mockResolvedValue(
      '8d5ac86a-bca6-4e10-a915-f6807628a05e'
    );
    lookupMusicBrainzIsrcRecording.mockResolvedValue({
      id: '8d5ac86a-bca6-4e10-a915-f6807628a05e',
      relations: [{ url: { resource: 'https://music.youtube.com/watch?v=1' } }],
    });

    await expect(
      lookupIsrcUrlRels({
        isrc: 'USSM19922508',
        linksFromRelations: relations =>
          (relations ?? []).map(relation => ({
            provider: 'youtube_music',
            url: relation.url?.resource ?? '',
            provenance: 'musicbrainz_url_rel',
            confidence: 0.7,
          })),
        record,
      })
    ).resolves.toEqual({
      mbid: '8d5ac86a-bca6-4e10-a915-f6807628a05e',
      degraded: [],
      links: [
        expect.objectContaining({
          provider: 'youtube_music',
          provenance: 'musicbrainz_url_rel',
        }),
      ],
    });
    expect(record).not.toHaveBeenCalled();
  });

  it('keeps the recording id when the url-rel read times out', async () => {
    const mbid = '8d5ac86a-bca6-4e10-a915-f6807628a05e';
    lookupMusicBrainzIsrcId.mockResolvedValue(mbid);
    lookupMusicBrainzIsrcRecording.mockRejectedValue(
      new MusicBrainzError('Request timeout', undefined, 'TIMEOUT')
    );

    await expect(
      lookupIsrcUrlRels({
        isrc: 'USSM19922508',
        linksFromRelations: () => [],
        record,
      })
    ).resolves.toEqual({
      links: [],
      mbid,
      degraded: [{ source: 'musicbrainz', reason: 'timeout' }],
    });
    expect(record).toHaveBeenCalledWith('musicbrainz', { status: 'timeout' });
  });

  it('names an outage instead of pretending MusicBrainz had no links', async () => {
    lookupMusicBrainzIsrcId.mockRejectedValue(
      new MusicBrainzError('down', 503, 'UPSTREAM')
    );
    lookupMusicBrainzIsrcRecording.mockRejectedValue(
      new MusicBrainzError('down', 503, 'UPSTREAM')
    );

    await expect(
      lookupIsrcUrlRels({
        isrc: 'USSM19922508',
        linksFromRelations: () => [],
        record,
      })
    ).resolves.toEqual({
      links: [],
      mbid: null,
      degraded: [{ source: 'musicbrainz', reason: 'unavailable' }],
    });
    expect(record).toHaveBeenCalledWith('musicbrainz', {
      status: 'upstream_error',
      httpStatus: null,
    });
  });

  it('serves a retained recording as stale when the live read times out', async () => {
    redisStore.set(musicBrainzIsrcCacheKey('USSM19922508'), retained);
    lookupMusicBrainzIsrcRecording.mockRejectedValue(
      new MusicBrainzError('Request timeout', undefined, 'TIMEOUT')
    );

    await expect(
      lookupIsrcUrlRels({
        isrc: 'USSM19922508',
        now,
        linksFromRelations: relations =>
          (relations ?? []).map(relation => ({
            provider: 'youtube_music',
            url: relation.url?.resource ?? '',
            provenance: 'musicbrainz_url_rel',
            confidence: 0.7,
          })),
        record,
      })
    ).resolves.toEqual({
      mbid: retained.mbid,
      degraded: [{ source: 'musicbrainz', reason: 'stale' }],
      links: [
        expect.objectContaining({
          url: 'https://music.youtube.com/watch?v=cached',
        }),
      ],
    });
    expect(record).toHaveBeenCalledWith('musicbrainz', { status: 'timeout' });
  });

  it('keeps a closed quota as rate_limited instead of serving the retained copy', async () => {
    redisStore.set(musicBrainzIsrcCacheKey('USSM19922508'), retained);
    lookupMusicBrainzIsrcRecording.mockRejectedValue(
      new MusicBrainzError('Rate limit exceeded', 429, 'RATE_LIMITED')
    );

    await expect(
      lookupIsrcUrlRels({
        isrc: 'USSM19922508',
        now,
        linksFromRelations: () => [
          {
            provider: 'youtube_music',
            url: 'https://music.youtube.com/watch?v=should-not-serve',
            provenance: 'musicbrainz_url_rel',
            confidence: 0.7,
          },
        ],
        record,
      })
    ).resolves.toEqual({
      links: [],
      mbid: null,
      degraded: [{ source: 'musicbrainz', reason: 'rate_limited' }],
    });
    expect(record).toHaveBeenCalledWith('musicbrainz', {
      status: 'rate_limited',
      retryAfterMs: null,
    });
  });

  it('skips the live read when the cached recording is still fresh', async () => {
    redisStore.set(musicBrainzIsrcCacheKey('us-sm19922508'), {
      ...retained,
      storedAt: now - 60_000,
    });

    await expect(
      lookupIsrcUrlRels({
        isrc: 'us-sm19922508',
        now,
        linksFromRelations: relations =>
          (relations ?? []).map(relation => ({
            provider: 'youtube_music',
            url: relation.url?.resource ?? '',
            provenance: 'musicbrainz_url_rel',
            confidence: 0.7,
          })),
        record,
      })
    ).resolves.toEqual({
      mbid: retained.mbid,
      degraded: [],
      links: [
        expect.objectContaining({
          url: 'https://music.youtube.com/watch?v=cached',
        }),
      ],
    });
    expect(lookupMusicBrainzIsrcRecording).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });
});
