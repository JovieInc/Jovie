import { NextResponse } from 'next/server';
import { defineRoute, publicAccess } from '@/lib/api/route-pipeline';
import { rateLimitBy } from '@/lib/api/route-rate-limit';
import {
  type SignedInRouteInput,
  signedInAccess,
} from '@/lib/api/signed-in-access';
import { getOptionalAuth } from '@/lib/auth/cached';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { generalLimiter } from '@/lib/rate-limit';
import {
  getSharedViewViewerState,
  revokeView,
} from '@/lib/views/service.server';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ token: string }> };

export const GET = defineRoute(
  {
    route: '/api/views/[token]',
    access: publicAccess(),
    errorMessage: 'Failed to load view viewer state',
  },
  async (_, { params }: RouteContext) => {
    const { token } = await params;
    const { userId } = await getOptionalAuth();
    const state = userId
      ? await getSharedViewViewerState(token, userId)
      : 'anonymous';
    if (!state) {
      return NextResponse.json({ error: 'View not found' }, { status: 404 });
    }
    return NextResponse.json({ state });
  }
);

export const DELETE = defineRoute(
  {
    route: '/api/views/[token]',
    access: signedInAccess(),
    rateLimit: rateLimitBy({
      limiter: generalLimiter,
      key: ({ auth }) => auth.userId,
    }),
    errorMessage: 'Failed to revoke view',
  },
  async ({ auth }: SignedInRouteInput, { params }: RouteContext) => {
    const { token } = await params;
    if (!(await revokeView(token, auth.userId))) {
      return NextResponse.json(
        { error: 'View not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    return new Response(null, { status: 204, headers: NO_STORE_HEADERS });
  }
);
