import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { LIBRARY_SHARE_DROP_ACCESS_TTL_MS } from '@/lib/library-share/access-cookie';
import { LIBRARY_SHARE_DROP_COOKIE } from '@/lib/library-share/constants';
import { unlockLibraryShareDrop } from '@/lib/library-share/service';
import {
  createRateLimitHeaders,
  getClientIP,
  rateLimitDenialStatus,
} from '@/lib/rate-limit';
import { libraryDropUnlockLimiter } from '@/lib/rate-limit/public-anonymous-limiters';

export const runtime = 'nodejs';

const unlockSchema = z.object({
  passphrase: z.string().min(1).max(128),
});

interface RouteParams {
  readonly params: Promise<{ token: string }>;
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  const { token } = await params;
  const parsed = unlockSchema.safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid passphrase' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rateLimit = await libraryDropUnlockLimiter.limit(
    `${getClientIP(request)}:${token}`
  );
  if (!rateLimit.success) {
    return NextResponse.json(
      { error: 'Too many attempts. Try again in a few minutes.' },
      {
        status: rateLimitDenialStatus(rateLimit),
        headers: { ...NO_STORE_HEADERS, ...createRateLimitHeaders(rateLimit) },
      }
    );
  }

  const accessCookie = await unlockLibraryShareDrop(
    token,
    parsed.data.passphrase
  );

  if (!accessCookie) {
    return NextResponse.json(
      { error: 'Incorrect passphrase' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const response = NextResponse.json(
    { ok: true },
    { headers: NO_STORE_HEADERS }
  );
  response.cookies.set(LIBRARY_SHARE_DROP_COOKIE, accessCookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: LIBRARY_SHARE_DROP_ACCESS_TTL_MS / 1000,
    path: '/',
  });

  return response;
}
