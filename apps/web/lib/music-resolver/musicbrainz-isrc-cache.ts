import 'server-only';

import { CACHE_TTL } from '@/lib/cache/tags';
import type { MusicBrainzRelation } from '@/lib/dsp-enrichment/types';
import { getRedis } from '@/lib/redis';

/**
 * MusicBrainz core data is CC0. This keeps one ISRC recording id and its
 * url-rels. A fresh hit skips the live read. A retained hit is served only
 * when that read fails for a reason other than rate_limited.
 */
export const MUSICBRAINZ_ISRC_FRESH_SECONDS = CACHE_TTL.DAY;
export const MUSICBRAINZ_ISRC_RETAIN_SECONDS = CACHE_TTL.WEEK;
const RELATION_CAP = 64;

export interface CachedMusicBrainzIsrc {
  readonly mbid: string | null;
  readonly relations: readonly MusicBrainzRelation[];
  readonly storedAt: number;
}

interface CacheRedis {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, options: { ex: number }): Promise<unknown>;
}

export function musicBrainzIsrcCacheKey(isrc: string): string {
  return `mb:isrc-url-rel:v1:${isrc.toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
}

export function isFreshMusicBrainzIsrc(
  cached: CachedMusicBrainzIsrc,
  now: number
): boolean {
  return now - cached.storedAt < MUSICBRAINZ_ISRC_FRESH_SECONDS * 1000;
}

function isRelation(value: unknown): value is MusicBrainzRelation {
  return typeof value === 'object' && value !== null;
}

function readPayload(value: unknown): CachedMusicBrainzIsrc | null {
  if (!value || typeof value !== 'object') return null;
  const cached = value as Partial<CachedMusicBrainzIsrc>;
  if (
    typeof cached.storedAt !== 'number' ||
    !Number.isFinite(cached.storedAt)
  ) {
    return null;
  }
  if (cached.mbid !== null && typeof cached.mbid !== 'string') return null;
  if (
    !Array.isArray(cached.relations) ||
    cached.relations.length > RELATION_CAP
  ) {
    return null;
  }
  if (!cached.relations.every(isRelation)) return null;
  return {
    mbid: cached.mbid ?? null,
    relations: cached.relations,
    storedAt: cached.storedAt,
  };
}

async function redisClient(): Promise<CacheRedis | null> {
  return getRedis() as CacheRedis | null;
}

export async function readMusicBrainzIsrcCache(
  isrc: string
): Promise<CachedMusicBrainzIsrc | null> {
  const redis = await redisClient();
  if (!redis) return null;
  try {
    return readPayload(await redis.get(musicBrainzIsrcCacheKey(isrc)));
  } catch {
    return null;
  }
}

export async function writeMusicBrainzIsrcCache(
  isrc: string,
  recording: {
    readonly mbid: string | null;
    readonly relations: readonly MusicBrainzRelation[];
  },
  now: number
): Promise<void> {
  if (recording.relations.length > RELATION_CAP) return;
  const redis = await redisClient();
  if (!redis) return;
  try {
    await redis.set(
      musicBrainzIsrcCacheKey(isrc),
      {
        mbid: recording.mbid,
        relations: recording.relations,
        storedAt: now,
      },
      { ex: MUSICBRAINZ_ISRC_RETAIN_SECONDS }
    );
  } catch {
    // A cache miss leaves the live read as the answer.
  }
}
