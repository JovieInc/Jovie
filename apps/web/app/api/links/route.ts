import { NextResponse } from 'next/server';
import { BASE_URL } from '@/constants/app';
import {
  type AccessPolicy,
  defineRoute,
  type RateLimitStage,
} from '@/lib/api/route-pipeline';
import { isCodeFlagEnabled } from '@/lib/flags/code-flags';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import {
  createRateLimitHeaders,
  getClientIP,
  publicArtistApiLimiter,
} from '@/lib/rate-limit';
import { makeLinkInputSchema } from '@/lib/smart-link-mvp/contract';
import { createSmartLink } from '@/lib/smart-link-mvp/create-link';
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
  if (code === 'FEATURE_DISABLED') return 404;
  if (code === 'RATE_LIMITED' || code === 'LIMIT_REACHED') return 429;
  if (code === 'BUDGET_EXHAUSTED') return 503;
  if (code === 'UNSUPPORTED_INPUT') return 400;
  return 502;
}

/** Off unless FEATURE_SMART_LINK_MVP=true. */
function smartLinkMvpAccess(): AccessPolicy<null> {
  return {
    name: 'smart-link-mvp',
    async authorize() {
      if (!isCodeFlagEnabled('SMART_LINK_MVP')) {
        return {
          ok: false,
          status: 404,
          body: { status: 'error', code: 'FEATURE_DISABLED' },
        };
      }
      return { ok: true, auth: null };
    },
  };
}

const rateLimit: RateLimitStage<null> = async ({
  request,
  responseHeaders,
}) => {
  const limit = await publicArtistApiLimiter.limit(getClientIP(request));
  if (limit.success) return null;
  return NextResponse.json(
    {
      status: 'error',
      code: limit.unavailable ? 'UPSTREAM_FAILURE' : 'RATE_LIMITED',
    },
    {
      status: limit.unavailable ? 503 : 429,
      headers: {
        ...responseHeaders,
        ...createRateLimitHeaders(limit),
        'Retry-After': '60',
      },
    }
  );
};

/**
 * Public Jovie link creation. Off unless FEATURE_SMART_LINK_MVP=true.
 * Anonymous callers are rate limited and capped at three new links a month.
 * Repeats of the same recording return the existing link.
 */
export const POST = defineRoute(
  {
    route: ROUTE,
    access: smartLinkMvpAccess(),
    rateLimit,
    body: {
      schema: makeLinkInputSchema,
      maxBodySize: BODY_MAX_BYTES,
      invalidBody: () => ({ status: 'error', code: 'UNSUPPORTED_INPUT' }),
    },
  },
  async ({ request, body }) => {
    const result = await createSmartLink({
      query: body.query,
      ...(body.kind ? { kind: body.kind } : {}),
      origin: new URL(BASE_URL).origin,
      actor: await resolveLinkActor(request),
      store: createSmartLinkStore(),
      resolver: createSmartLinkResolver(),
    });
    return NextResponse.json(result, {
      status: statusFor(result.code, result.status),
      headers: NO_STORE_HEADERS,
    });
  }
);

export const GET = defineRoute(
  {
    route: ROUTE,
    access: smartLinkMvpAccess(),
  },
  () =>
    new Response(null, {
      status: 405,
      headers: { ...NO_STORE_HEADERS, Allow: 'POST' },
    })
);
