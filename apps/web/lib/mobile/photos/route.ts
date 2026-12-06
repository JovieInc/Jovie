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
