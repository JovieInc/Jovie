import 'server-only';

import crypto from 'node:crypto';
import * as Sentry from '@sentry/nextjs';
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

/**
 * The window and this rate are the only evidence for the window's size, so
 * every claim is counted where production can read it. Sentry's metrics SDK
 * aggregates counter samples and closed attributes keep a spoofed key from
 * creating high-cardinality telemetry (the same shape as
 * `recordAnonymousBotMetric`).
 */
function countClaim(surface: string, claim: WriteClaim): void {
  try {
    Sentry.metrics?.count('traffic.write_claim', 1, {
      attributes: { surface, claim },
    });
  } catch {
    return;
  }
}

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
  const surface = parts[0] ?? 'unknown';
  if (!store) {
    countClaim(surface, 'unavailable');
    return 'unavailable';
  }
  try {
    const result = await store.set(hashedKey(parts), '1', {
      nx: true,
      px: windowMs,
    });
    const claim: WriteClaim = result === 'OK' ? 'claimed' : 'duplicate';
    countClaim(surface, claim);
    return claim;
  } catch (error) {
    logger.warn('[traffic] write dedupe unavailable', {
      error: error instanceof Error ? error.message : String(error),
    });
    countClaim(surface, 'unavailable');
    return 'unavailable';
  }
}
