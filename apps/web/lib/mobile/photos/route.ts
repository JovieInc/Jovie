import 'server-only';

import { NextResponse } from 'next/server';
import type { AccessPolicy } from '@/lib/api/route-pipeline';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS, RETRY_AFTER_TRANSIENT } from '@/lib/http/headers';
import { requireMobileProfileSession } from '@/lib/mobile/session-auth';

export function photoError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE_HEADERS });
}

export const mobilePhotoAccess: AccessPolicy<{
  userId: string;
  profileId: string;
}> = {
  name: 'mobile-photo-owner',
  async authorize(request) {
    const authorization = request.headers.get('authorization');
    if (!authorization || !/^Bearer \S+$/i.test(authorization)) {
      return { ok: false, status: 401, body: { error: 'Unauthorized' } };
    }
    const session = await requireMobileProfileSession(
      new Request(request.url, { headers: { authorization } })
    );
    if ('errorResponse' in session) {
      return {
        ok: false,
        status: session.errorResponse.status,
        body: await session.errorResponse.json(),
      };
    }
    return {
      ok: true,
      auth: { userId: session.userId, profileId: session.profile.id },
    };
  },
};

export async function photoServiceUnavailable(
  operation: string,
  error: unknown
) {
  await captureError('Mobile photo service unavailable', error, { operation });
  return NextResponse.json(
    { error: 'Photo service temporarily unavailable' },
    {
      status: 503,
      headers: { ...NO_STORE_HEADERS, 'Retry-After': RETRY_AFTER_TRANSIENT },
    }
  );
}

// The browser and Ovie can redeem a signed link with their own authenticated
// session. Mobile also uses this endpoint to request a fresh proof.
export const photoMediaAccess: typeof mobilePhotoAccess = {
  name: 'private-photo-media',
  async authorize(request) {
    const mobile = await mobilePhotoAccess.authorize(request);
    if (mobile.ok || !new URL(request.url).searchParams.has('proof'))
      return mobile;

    let userId: string | undefined | null;
    if (request.headers.has('authorization')) {
      const { resolveOviePrincipal } = await import('@/lib/ovie/mcp/principal');
      const principal = await resolveOviePrincipal(request);
      if (
        principal.authenticated &&
        principal.isAdmin &&
        principal.scopes.includes('ovie:read')
      ) {
        userId = principal.subject;
      }
    } else {
      const { getCachedAuth } = await import('@/lib/auth/cached');
      ({ userId } = await getCachedAuth());
    }
    if (!userId) return mobile;

    const { activePhotoOwner } = await import('./approved-read');
    const owner = await activePhotoOwner(userId);
    return owner ? { ok: true, auth: owner } : mobile;
  },
};
