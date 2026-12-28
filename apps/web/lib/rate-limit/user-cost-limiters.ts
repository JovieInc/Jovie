import { NextResponse } from 'next/server';
import { RATE_LIMITERS } from './config';
import { createRateLimiter, type RateLimiter } from './rate-limiter';
import {
  createRateLimitHeaders,
  rateLimitDenialMessage,
  rateLimitDenialStatus,
} from './utils';

/** Per-account cost limiters (JOV-17313). Always key on the user id. */
export const userUploadsLimiter = createRateLimiter(RATE_LIMITERS.userUploads);
export const userAiGenerationLimiter = createRateLimiter(
  RATE_LIMITERS.userAiGeneration
);
export const userPaidEnrichmentLimiter = createRateLimiter(
  RATE_LIMITERS.userPaidEnrichment,
  { requireRedis: true }
);
export const adminCostRoutesLimiter = createRateLimiter(
  RATE_LIMITERS.adminCostRoutes
);
export const aiChatVoicePromoLimiter = createRateLimiter(
  RATE_LIMITERS.aiChatVoicePromo,
  { requireRedis: true }
);
export const aiChatVoicePromoBurstLimiter = createRateLimiter(
  RATE_LIMITERS.aiChatVoicePromoBurst,
  { requireRedis: true }
);
export const aiChatRetouchLimiter = createRateLimiter(
  RATE_LIMITERS.aiChatRetouch,
  { requireRedis: true }
);
export const aiChatRetouchBurstLimiter = createRateLimiter(
  RATE_LIMITERS.aiChatRetouchBurst,
  { requireRedis: true }
);

/** Cover requests across all artists. Always key on ALBUM_ART_GLOBAL_KEY. */
export const ALBUM_ART_GLOBAL_KEY = 'all';
export const albumArtGenerationGlobalLimiter = createRateLimiter(
  RATE_LIMITERS.albumArtGenerationGlobal,
  { requireRedis: true }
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

/**
 * Consume one unit of `limiter` for `userId`. Returns null when allowed, or a
 * 429 (503 when a fail-closed backend is down) JSON response with the
 * standard rate-limit headers. Call after auth and before the expensive work.
 */
export async function limitUserOr429(
  limiter: Pick<RateLimiter, 'limit'>,
  userId: string,
  options: {
    readonly message?: string;
    readonly headers?: Readonly<Record<string, string>>;
  } = {}
): Promise<NextResponse | null> {
  const result = await limiter.limit(userId);
  if (result.success) return null;
  const message =
    options.message ?? 'Too many requests. Please wait before trying again.';
  return NextResponse.json(
    { error: rateLimitDenialMessage(result, message) },
    {
      status: rateLimitDenialStatus(result),
      headers: {
        ...options.headers,
        ...createRateLimitHeaders(result),
        'Cache-Control': 'no-store',
      },
    }
  );
}

/**
 * Chat-tool budget check, burst first then daily, mirroring album art. Returns
 * null when allowed, or the RATE_LIMITED payload the tool hands the model.
 */
export async function limitChatToolUse(
  limiters: readonly Pick<RateLimiter, 'limit'>[],
  userId: string,
  message: string
) {
  for (const limiter of limiters) {
    const result = await limiter.limit(userId);
    if (!result.success) {
      return {
        success: false as const,
        retryable: true,
        errorCode: 'RATE_LIMITED' as const,
        error: result.reason ?? message,
      };
    }
  }
  return null;
}

/**
 * Route-pipeline rate-limit stage for operator routes that spend on paid APIs
 * or AI. Keys on the signed-in admin; a request with no user id falls through
 * to the access check that already denied it.
 */
export async function adminCostRateLimit(input: {
  readonly auth: { readonly userId: string | null };
  readonly responseHeaders?: Readonly<Record<string, string>>;
}): Promise<NextResponse | null> {
  if (!input.auth.userId) return null;
  return limitUserOr429(adminCostRoutesLimiter, input.auth.userId, {
    message: 'Too many operator runs. Please wait before trying again.',
    headers: input.responseHeaders,
  });
}
