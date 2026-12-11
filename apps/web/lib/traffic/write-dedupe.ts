import 'server-only';

import crypto from 'node:crypto';
import { getRedisClient } from '@/lib/rate-limit/redis-limiter';
import { logger } from '@/lib/utils/logger';

/**
 * Window a repeated traffic write is collapsed into one row. These endpoints
 * write analytics only, so a duplicate inside the window is dropped rather
 * than queued for a second insert.
 */
export const TRAFFIC_WRITE_WINDOW_MS = 60_000;

const KEY_PREFIX = 'traffic-write:v1';

/** The slice of the Redis client this module needs; a fake satisfies it in tests. */
export interface ClaimStore {
  set(
    key: string,
    value: string,
    options: { nx: true; px: number }
  ): Promise<unknown>;
}

export type WriteClaim = 'claimed' | 'duplicate' | 'unavailable';

function hashedKey(parts: readonly string[]): string {
  const digest = crypto
    .createHash('sha256')
    .update(parts.join('\u0000'))
    .digest('hex');
  return `${KEY_PREFIX}:${digest.slice(0, 40)}`;
}

/**
 * Durably claim one traffic write. Public endpoint state must live in a
 * cross-instance store (.claude/rules/security.md), so this is a Redis
 * `SET NX` and never an in-process map.
 *
 * Analytics-only callers fail open: when Redis is missing, the claim reports
 * `unavailable` and the caller keeps the write. The durable rate limiter in
 * front of each route still owns abuse control, so an outage here costs a
 * duplicate row rather than an accepted flood.
 */
export async function claimTrafficWrite(
  parts: readonly string[],
  windowMs: number = TRAFFIC_WRITE_WINDOW_MS,
  store: ClaimStore | null = getRedisClient()
): Promise<WriteClaim> {
  if (!store) return 'unavailable';
  try {
    const result = await store.set(hashedKey(parts), '1', {
      nx: true,
      px: windowMs,
    });
    return result === 'OK' ? 'claimed' : 'duplicate';
  } catch (error) {
    logger.warn('[traffic] write dedupe unavailable', {
      error: error instanceof Error ? error.message : String(error),
    });
    return 'unavailable';
  }
}
