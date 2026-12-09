/**
 * Egress budgets for the in-house music resolver's direct DSP calls.
 *
 * These live outside `limiters.ts` because the resolver's provider boundary
 * imports them lazily, and the two buckets defend one thing: the free,
 * unauthenticated catalog endpoints (`itunes.apple.com`, `api.deezer.com`)
 * that a resolve fans out to on every query. Without a shared budget a burst
 * became Apple's per-IP ban instead of backpressure.
 *
 * `requireRedis` stays off for both: a Redis outage degrades the limit to
 * advisory rather than stopping every resolve.
 */

import { RATE_LIMITERS } from './config';
import { createRateLimiter } from './rate-limiter';

/** Apple Music catalog lookups: 80 requests per minute across the fleet. */
export const appleMusicLookupLimiter = createRateLimiter(
  RATE_LIMITERS.appleMusicLookup
);

/** Deezer catalog lookups: 40 requests per minute across the fleet. */
export const deezerLookupLimiter = createRateLimiter(
  RATE_LIMITERS.deezerLookup
);
