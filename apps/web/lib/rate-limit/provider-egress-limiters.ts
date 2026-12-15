/**
 * Egress budgets for the resolver's direct, unauthenticated DSP calls. Without
 * a shared budget a burst became Apple's per-IP ban instead of backpressure.
 * `requireRedis` stays off so a Redis outage degrades these to advisory.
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
