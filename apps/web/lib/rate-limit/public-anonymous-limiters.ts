import { RATE_LIMITERS } from './config';
import { createRateLimiter } from './rate-limiter';

/** Per-IP acquisition write budget. Fails closed without durable Redis. */
export const acquisitionCaptureIpLimiter = createRateLimiter(
  RATE_LIMITERS.acquisitionCaptureIp,
  { requireRedis: true }
);

/** Global acquisition write budget. Fails closed without durable Redis. */
export const acquisitionCaptureGlobalLimiter = createRateLimiter(
  RATE_LIMITERS.acquisitionCaptureGlobal,
  { requireRedis: true }
);

/**
 * Handle availability checks: 30/minute per IP. Fail-closed without Redis so
 * cold starts cannot reset the enumeration budget.
 */
export const handleCheckLimiter = createRateLimiter(RATE_LIMITERS.handleCheck, {
  requireRedis: true,
});

/**
 * Public profile capture dismissal. Fail-closed without Redis (no per-instance
 * memory fallback).
 */
export const publicProfileCaptureDismissalLimiter = createRateLimiter(
  RATE_LIMITERS.publicProfileCaptureDismissal,
  { requireRedis: true }
);

/**
 * Public profile PAC telemetry. Fail-closed without Redis (no per-instance
 * memory fallback).
 */
export const publicProfilePacEventLimiter = createRateLimiter(
  RATE_LIMITERS.publicProfilePacEvent,
  { requireRedis: true }
);

/** Library drop passphrase unlocks; fails closed without Redis. */
export const libraryDropUnlockLimiter = createRateLimiter(
  RATE_LIMITERS.libraryDropUnlock,
  { requireRedis: true }
);
