import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const redisStore = vi.hoisted(() => new Map<string, unknown>());
const redisSet = vi.hoisted(() => vi.fn());

vi.mock('@/lib/redis', () => ({
  getRedis: () => ({
    get: async (key: string) => redisStore.get(key) ?? null,
    set: redisSet,
  }),
}));

import {
  MUSICBRAINZ_ISRC_RETAIN_SECONDS,
  musicBrainzIsrcCacheKey,
  readMusicBrainzIsrcCache,
  writeMusicBrainzIsrcCache,
} from './musicbrainz-isrc-cache';

describe('MusicBrainz ISRC cache', () => {
  beforeEach(() => {
    redisStore.clear();
    redisSet.mockReset();
    redisSet.mockImplementation(async (key: string, value: unknown) => {
      redisStore.set(key, value);
    });
  });

  it('normalizes the ISRC and ignores a corrupt payload', async () => {
    expect(musicBrainzIsrcCacheKey('us-sm19922508')).toBe(
      'mb:isrc-url-rel:v1:USSM19922508'
    );
    redisStore.set(musicBrainzIsrcCacheKey('USSM19922508'), {
      mbid: 12,
      relations: [],
      storedAt: 1,
    });

    await expect(readMusicBrainzIsrcCache('USSM19922508')).resolves.toBeNull();
  });

  it('retains a recording for a week', async () => {
    await writeMusicBrainzIsrcCache(
      'USSM19922508',
      { mbid: null, relations: [] },
      1_700_000_000_000
    );

    expect(redisSet).toHaveBeenCalledWith(
      'mb:isrc-url-rel:v1:USSM19922508',
      {
        mbid: null,
        relations: [],
        storedAt: 1_700_000_000_000,
      },
      { ex: MUSICBRAINZ_ISRC_RETAIN_SECONDS }
    );
  });
});
