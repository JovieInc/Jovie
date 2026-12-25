import * as Sentry from '@sentry/nextjs';
import { NextResponse } from 'next/server';
import { BASE_URL } from '@/constants/app';
import {
  defineRoute,
  publicAccess,
  type RateLimitStage,
} from '@/lib/api/route-pipeline';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import {
  createRateLimitHeaders,
  getClientIP,
  MemoryRateLimiter,
  type RateLimitResult,
  smartLinkCreateGlobalLimiter,
  smartLinkCreateLimiter,
} from '@/lib/rate-limit';
import { scheduleSmartLinkArtistCredits } from '@/lib/smart-link-mvp/artist-credits.server';
import { makeLinkInputSchema } from '@/lib/smart-link-mvp/contract';
import { createSmartLink } from '@/lib/smart-link-mvp/create-link';
import { rememberLinkCreator } from '@/lib/smart-link-mvp/creator-cookie';
import { resolveLinkActor } from '@/lib/smart-link-mvp/principal';
import { createSmartLinkResolver } from '@/lib/smart-link-mvp/resolve';
import { createSmartLinkStore } from '@/lib/smart-link-mvp/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const ROUTE = '/api/links';
const BODY_MAX_BYTES = 4_096;

function statusFor(code: string | undefined, domain: string): number {
  if (
    domain === 'created' ||
    domain === 'existing' ||
    domain === 'needs_choice'
  ) {
    return 200;
  }
  if (domain === 'not_found' || code === 'NOT_FOUND') return 404;
  if (code === 'RATE_LIMITED' || code === 'LIMIT_REACHED') return 429;
  if (code === 'BUDGET_EXHAUSTED') return 503;
  if (code === 'UNSUPPORTED_INPUT') return 400;
  return 502;
}

/**
 * Per-instance burst guard used only while the shared limiter backend is
 * down. Degrade, not die: creation keeps working, the monthly anonymous quota
 * is still enforced atomically in the database, and the outage is reported.
 */
const degradedCreateLimiter = new MemoryRateLimiter({
  name: 'Jovie link create (degraded)',
  limit: 5,
  window: '1 h',
  prefix: 'links:create:degraded',
  trafficClass: 'anonymous',
  analytics: false,
  algorithm: 'fixed-window',
});

const GLOBAL_KEY = 'global';

function backendDown(result: RateLimitResult): boolean {
  return result.unavailable === true || result.degraded === true;
}

function rateLimited(
  limit: RateLimitResult,
  responseHeaders: Readonly<Record<string, string>>,
  retryAfterSeconds: number
) {
  return NextResponse.json(
    { status: 'error', code: 'RATE_LIMITED' },
    {
      status: 429,
      headers: {
        ...responseHeaders,
        ...createRateLimitHeaders(limit),
        'Retry-After': String(retryAfterSeconds),
      },
    }
  );
}

/**
 * Per-IP limit, then a global daily ceiling, both before any provider call.
 * If the shared backend is down, a per-instance limit takes over and the
 * outage is reported. Degrade, not die.
 */
const rateLimit: RateLimitStage<null> = async ({
  request,
  responseHeaders,
}) => {
  const ip = getClientIP(request);
  const [perIp, global] = await Promise.all([
    smartLinkCreateLimiter.limit(ip),
    smartLinkCreateGlobalLimiter.limit(GLOBAL_KEY),
  ]);

  if (backendDown(perIp) || backendDown(global)) {
    Sentry.captureMessage('Jovie link create: rate-limit backend degraded', {
      level: 'warning',
      tags: { route: ROUTE, fallback: 'memory' },
    });
    const fallback = await degradedCreateLimiter.limit(ip);
    return fallback.success
      ? null
      : rateLimited(fallback, responseHeaders, 3_600);
  }
  if (!perIp.success) return rateLimited(perIp, responseHeaders, 3_600);
  if (!global.success) return rateLimited(global, responseHeaders, 3_600);
  return null;
};

/**
 * Public Jovie link creation. No account needed.
 * Anonymous callers are rate limited and capped at three new links a month.
 * Repeats of the same recording return the existing link.
 */
export const POST = defineRoute(
  {
    route: ROUTE,
    access: publicAccess(),
    rateLimit,
    body: {
      schema: makeLinkInputSchema,
      maxBodySize: BODY_MAX_BYTES,
      invalidBody: () => ({ status: 'error', code: 'UNSUPPORTED_INPUT' }),
    },
  },
  async ({ request, body }) => {
    const resolver = createSmartLinkResolver();
    const result = await createSmartLink({
      query: body.query,
      ...(body.kind ? { kind: body.kind } : {}),
      origin: new URL(BASE_URL).origin,
      actor: await resolveLinkActor(request),
      store: createSmartLinkStore(),
      resolver,
    });
    // JOV-16580: a new link makes its artists claimable. Runs after the
    // response, so a Spotify or profile failure never fails creation.
    const linkCode = result.code;
    const response = NextResponse.json(result, {
      status: statusFor(result.code, result.status),
      headers: NO_STORE_HEADERS,
    });
    if (result.status === 'created' && linkCode) {
      rememberLinkCreator(response, linkCode);
      scheduleSmartLinkArtistCredits(linkCode);
    }
    return response;
  }
);

export const GET = defineRoute(
  {
    route: ROUTE,
    access: publicAccess(),
  },
  () =>
    new Response(null, {
      status: 405,
      headers: { ...NO_STORE_HEADERS, Allow: 'POST' },
    })
);
