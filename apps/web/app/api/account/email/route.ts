import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getRequestSession } from '@/lib/auth/request-session';
import { isUnauthorizedSessionError, withDbSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { captureError } from '@/lib/error-tracking';
import { parseJsonBody } from '@/lib/http/parse-json';
import {
  checkAccountEmailRateLimit,
  createRateLimitHeaders,
  getClientIP,
} from '@/lib/rate-limit';
import { normalizeEmail } from '@/lib/utils/email';
import { logger } from '@/lib/utils/logger';
import { accountEmailSyncSchema } from '@/lib/validation/schemas';

export const runtime = 'nodejs';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

/** Deployed clients may still send `{ email }`. Absence is valid; a present value must match the session. */
const optionalAccountEmailBody = accountEmailSyncSchema.partial();

function jsonError(
  error: string,
  status: number,
  extraHeaders?: Record<string, string>
) {
  return NextResponse.json(
    { error },
    {
      status,
      headers: extraHeaders
        ? { ...NO_STORE_HEADERS, ...extraHeaders }
        : NO_STORE_HEADERS,
    }
  );
}

export async function POST(request: Request) {
  try {
    const clientIp = getClientIP(request);
    const rateLimitResult = await checkAccountEmailRateLimit(clientIp);
    if (!rateLimitResult.success) {
      return jsonError(
        rateLimitResult.reason ?? 'Rate limit exceeded',
        429,
        createRateLimitHeaders(rateLimitResult)
      );
    }

    const parsedBody = await parseJsonBody<unknown>(request, {
      route: 'POST /api/account/email',
      headers: NO_STORE_HEADERS,
      allowEmptyBody: true,
      emptyBodyValue: {},
    });
    if (!parsedBody.ok) {
      return parsedBody.response;
    }

    const bodyResult = optionalAccountEmailBody.safeParse(parsedBody.data);
    if (!bodyResult.success) {
      return jsonError('Invalid email address', 400);
    }

    const session = await getRequestSession('fresh');
    const sessionUser = session?.user;
    if (!sessionUser?.id) {
      return jsonError('Unauthorized', 401);
    }

    const sessionEmail = normalizeEmail(sessionUser.email ?? '');
    if (sessionUser.emailVerified !== true || !sessionEmail) {
      return jsonError('Email address is not verified', 403);
    }

    const bodyEmail = bodyResult.data.email;
    if (bodyEmail !== undefined && normalizeEmail(bodyEmail) !== sessionEmail) {
      return jsonError('Email does not match the signed-in account', 400);
    }

    return await withDbSession(async userId => {
      const [user] = await db
        .select({
          id: users.id,
          email: users.email,
          betterAuthUserId: users.betterAuthUserId,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (!user) {
        return jsonError('User not found', 404);
      }

      if (user.betterAuthUserId && user.betterAuthUserId !== sessionUser.id) {
        return jsonError('Email does not match the signed-in account', 403);
      }

      if (normalizeEmail(user.email ?? '') !== sessionEmail) {
        await db
          .update(users)
          .set({ email: sessionEmail, updatedAt: new Date() })
          .where(eq(users.id, user.id));
      }

      return NextResponse.json(
        { success: true },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    });
  } catch (error) {
    if (isUnauthorizedSessionError(error)) {
      return jsonError('Unauthorized', 401);
    }
    logger.error('Failed to sync email address:', error);
    await captureError('Email address sync failed', error, {
      route: '/api/account/email',
      method: 'POST',
    });
    return jsonError('Unable to sync email address', 500);
  }
}
