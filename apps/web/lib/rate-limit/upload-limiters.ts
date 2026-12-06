import { RATE_LIMITERS } from './config';
import { createRateLimiter } from './rate-limiter';

/**
 * Rate limiter for avatar uploads
 * Limit: 3 uploads per minute per user
 */
export const avatarUploadLimiter = createRateLimiter(
  RATE_LIMITERS.avatarUpload
);

/**
 * Rate limiter for artwork uploads
 * Limit: 5 uploads per minute per user
 */
export const artworkUploadLimiter = createRateLimiter(
  RATE_LIMITERS.artworkUpload
);

/** One durable intent per admitted teleprompter upload. */
export const teleprompterUploadUserLimiter = createRateLimiter(
  RATE_LIMITERS.teleprompterUploadUser,
  { requireRedis: true }
);

/** Cross-account issuance ceiling for one client network identity. */
export const teleprompterUploadIpLimiter = createRateLimiter(
  RATE_LIMITERS.teleprompterUploadIp,
  { requireRedis: true }
);

export const uploadLimiters = {
  avatarUpload: avatarUploadLimiter,
  artworkUpload: artworkUploadLimiter,
  teleprompterUploadUser: teleprompterUploadUserLimiter,
  teleprompterUploadIp: teleprompterUploadIpLimiter,
};
