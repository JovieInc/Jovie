import { NextRequest } from 'next/server';
import { verifyOneClickUnsubscribeToken } from '@/lib/email/one-click-unsubscribe-token';
import { captureError } from '@/lib/error-tracking';
import { subscriptionArtist } from '@/lib/html/email-artist';
import { ask, done, oldLink, retry } from '@/lib/html/email-message';
import { stopEmailAlerts } from '@/lib/notifications/audience-alert-state';
import {
  buildInvalidRequestResponse,
  unsubscribeFromNotificationsDomain,
} from '@/lib/notifications/domain';
import { SUBSCRIPTION_MANAGEMENT_COOKIE } from '@/lib/notifications/management-token';
import { generalLimiter, getClientIP } from '@/lib/rate-limit';
import { logger } from '@/lib/utils/logger';
import {
  createNotificationJsonResponse,
  createRateLimitedResponse,
  createServerErrorResponse,
} from '../route-helpers';

/**
 * POST handler for notification unsubscriptions
 * Implements server-side analytics tracking for unsubscription events
 */
export async function POST(request: NextRequest) {
  const clientIp = getClientIP(request);
  const rateLimitResult = await generalLimiter.limit(clientIp);

  const fromMail =
    request.nextUrl.searchParams.has('token') &&
    !request.headers.get('content-type')?.includes('application/json');
  if (!rateLimitResult.success) {
    if (fromMail) return retry(429);
    return createRateLimitedResponse(rateLimitResult);
  }

  if (fromMail) return emailPage(request, true);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    const invalidResponse = buildInvalidRequestResponse();
    return createNotificationJsonResponse(
      invalidResponse.body,
      invalidResponse.status,
      rateLimitResult
    );
  }

  try {
    const result = await unsubscribeFromNotificationsDomain(body, {
      managementToken:
        request.cookies.get(SUBSCRIPTION_MANAGEMENT_COOKIE)?.value ?? null,
    });
    return createNotificationJsonResponse(
      result.body,
      result.status,
      rateLimitResult
    );
  } catch (error) {
    logger.error('[Notifications Unsubscribe] Error:', error);
    await captureError('Notification unsubscribe failed', error, {
      route: '/api/notifications/unsubscribe',
      method: 'POST',
    });
    return createServerErrorResponse(rateLimitResult);
  }
}

export function GET(request: NextRequest) {
  return emailPage(request, false);
}

async function emailPage(request: NextRequest, submit: boolean) {
  const token = request.nextUrl.searchParams.get('token');
  const decoded = token && verifyOneClickUnsubscribeToken(token);
  if (!decoded) return oldLink();
  try {
    const { subscriberId, email } = decoded;
    const artist = await subscriptionArtist(subscriberId, email);
    if (artist === null) return oldLink(410);
    if (!submit)
      return ask(
        artist
          ? `New music and shows from ${artist.name}`
          : 'New music and shows',
        artist
      );
    await stopEmailAlerts(subscriberId, email);
    return done(
      artist
        ? `No more emails from ${artist.name}`
        : 'No more emails about new music and shows',
      artist
    );
  } catch (error) {
    void captureError('Artist email unsubscribe failed', error);
    return retry(500, submit);
  }
}
