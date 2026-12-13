/**
 * Presigned upload token issuance limiter.
 *
 * Every upload-token route mints an owner-scoped Vercel Blob upload token that
 * authorizes one direct upload, so this shared budget is the only bound on the
 * tokens and bytes one signed-in account can spend (security.md "No Unlimited
 * Anything"): capability = presigned upload token issuance, 30 per hour per
 * signed-in user across every upload surface, enforced server-side.
 *
 * It deliberately lives outside `RATE_LIMITERS`: Company Guard size-500
 * baselines `config.ts` and `limiters.ts` and refuses any growth, while the
 * outage census in `outage-policy.ts` types every entry as a `RATE_LIMITERS`
 * key. Keeping config, limiter and its outage contract together here keeps
 * both intact.
 *
 * When hit: 429 with standard rate-limit headers. When Redis is unavailable:
 * deny as 503 (`mandatory`, fail closed) — never mint unmetered tokens.
 */
import type { RedisLimiterOutagePolicy } from './outage-policy';
import { createRateLimiter } from './rate-limiter';
import type { RateLimitConfig } from './types';

/** 30 upload tokens per hour per signed-in user, fixed window. */
export const UPLOAD_TOKEN_ISSUE_CONFIG = {
  name: 'Upload Token Issue',
  limit: 30,
  window: '1 h',
  prefix: 'upload_token_issue',
  analytics: false,
  algorithm: 'fixed-window',
  trafficClass: 'authenticated',
  requireRedis: true,
} as const satisfies RateLimitConfig;

/** Mandatory: a Redis outage denies issuance instead of failing open. */
export const UPLOAD_TOKEN_ISSUE_OUTAGE_POLICY = {
  class: 'mandatory',
  callerOnUnavailable: 'deny',
  quotaContribution: 'fixed-window',
} as const satisfies RedisLimiterOutagePolicy;

export const uploadTokenIssueLimiter = createRateLimiter(
  UPLOAD_TOKEN_ISSUE_CONFIG
);
