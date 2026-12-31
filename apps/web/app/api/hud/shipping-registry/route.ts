import { getSessionCookie } from 'better-auth/cookies';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/api/route-pipeline';
import { hasTestAuthSession } from '@/lib/auth/auth-session-cookies';
import { authorizeHud } from '@/lib/auth/hud';
import { isTestAuthBypassEnabled } from '@/lib/auth/test-mode';
import { readShippingRegistry } from '@/lib/ovie/shipping-registry/read.server';

export const runtime = 'nodejs';

function hasSessionCookie(request: NextRequest): boolean {
  try {
    return (
      Boolean(getSessionCookie(request)) ||
      (isTestAuthBypassEnabled() &&
        hasTestAuthSession(request.headers.get('cookie') ?? ''))
    );
  } catch {
    return true;
  }
}

export const GET = defineRoute(
  {
    route: '/api/hud/shipping-registry',
    access: {
      name: 'hud',
      async authorize(request) {
        const kioskToken = request.nextUrl.searchParams.get('kiosk');
        const auth = await authorizeHud(kioskToken, {
          hasSessionCookie: hasSessionCookie(request),
        });
        if (!auth.ok) {
          return {
            ok: false,
            status: 401,
            body: { error: 'Unauthorized', state: 'unauthorized' },
          };
        }
        return { ok: true, auth };
      },
    },
  },
  async () => NextResponse.json(await readShippingRegistry())
);
