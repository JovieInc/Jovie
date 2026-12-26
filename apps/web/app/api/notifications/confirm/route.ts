import { and, eq, isNull } from 'drizzle-orm';
import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { recordFunnelStep } from '@/lib/analytics/signup-funnel.server';
import { db } from '@/lib/db';
import { notificationSubscriptions } from '@/lib/db/schema/analytics';
import { createColonTokenFns } from '@/lib/email/hmac-token';
import {
  generateSubscribeConfirmToken,
  verifySubscribeConfirmToken,
} from '@/lib/email/subscribe-confirm-token';
import { captureError } from '@/lib/error-tracking';
import { subscriptionArtist } from '@/lib/html/email-artist';
import { oldLink, retry } from '@/lib/html/email-message';
import { syncAudienceAlertState } from '@/lib/notifications/audience-alert-state';
import { refreshAudience } from '@/lib/notifications/domain';
import { emailOtpVerifyLimiter } from '@/lib/notifications/email-otp-limiters';
import { detectInAppBrowser } from '@/lib/profile/one-right-thing/visitor-signals';
import { generalLimiter, getClientIP } from '@/lib/rate-limit';
import { getAccountMetricCohort } from '@/lib/utils/email';
import { createRateLimitedResponse } from '../route-helpers';

export const runtime = 'nodejs';

// Mail scanners follow links. New links go directly to the artist profile.
// Old, unbounded links cannot be safely upgraded into proof of consent.
const legacy = createColonTokenFns({
  domain: 'jovie:subscribe-confirm-token-secret',
  emailIndex: 1,
});
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token');
  const decoded = token && legacy.verify(token);
  if (!decoded) return oldLink(410);
  try {
    // The old signature can identify the public page, never establish consent.
    return oldLink(
      410,
      (await subscriptionArtist(decoded.first, decoded.second)) ?? undefined
    );
  } catch (error) {
    void captureError('Confirmation preview failed', error);
    return retry(500, false);
  }
}

const input = z.object({
  action: z.enum(['confirm', 'status']),
  artist: z.string().uuid(),
  token: z.string().max(512),
});

function reply(
  state: 'invalid' | 'pending' | 'confirmed' | 'retry',
  receipt?: string
) {
  return NextResponse.json(
    { state, receipt },
    {
      status: state === 'invalid' ? 400 : state === 'retry' ? 503 : 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}

export async function POST(request: NextRequest) {
  const ip = getClientIP(request);
  const limit = await generalLimiter.limit(ip);
  if (!limit.success) return createRateLimitedResponse(limit);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply('invalid');
  const { artist, action, token } = parsed.data;
  const id = token.split('.')[0];
  if (!z.string().uuid().safeParse(id).success) return reply('invalid');
  try {
    const {
      id: subscriptionId,
      creatorProfileId,
      channel,
      unsubscribedAt,
      confirmationToken,
      confirmedAt,
    } = notificationSubscriptions;
    const match = and(
      eq(subscriptionId, id),
      eq(creatorProfileId, artist),
      eq(channel, 'email'),
      isNull(unsubscribedAt)
    );
    const [row] = await db
      .select({
        key: confirmationToken,
        email: notificationSubscriptions.email,
        confirmedAt,
      })
      .from(notificationSubscriptions)
      .where(match)
      .limit(1);
    if (
      !row?.key ||
      !row.email ||
      !verifySubscribeConfirmToken(token, artist, row.key, action)
    )
      return reply('invalid');
    if (action === 'status')
      return reply(row.confirmedAt ? 'confirmed' : 'pending');

    const receipt = generateSubscribeConfirmToken(
      id,
      artist,
      row.key,
      'status'
    );
    if (row.confirmedAt) return reply('confirmed', receipt);
    const budget = await emailOtpVerifyLimiter.limit(`${row.email}:${ip}`);
    if (!budget.success) return createRateLimitedResponse(budget);

    const [updated] = await db
      .update(notificationSubscriptions)
      .set({ confirmedAt: new Date() })
      .where(
        and(
          match,
          eq(notificationSubscriptions.email, row.email),
          eq(confirmationToken, row.key),
          isNull(confirmedAt)
        )
      )
      .returning({ id: subscriptionId });
    if (updated) {
      const ua = request.headers.get('user-agent') ?? '';
      await recordFunnelStep({
        funnel: 'fan_subscribe',
        step: 'confirmed',
        cohort: getAccountMetricCohort(row.email),
        device: /iPhone/i.test(ua)
          ? 'iPhone'
          : /Android/i.test(ua)
            ? 'Android'
            : 'other',
        inAppBrowser: Boolean(detectInAppBrowser(ua)),
      });
      await syncAudienceAlertState(artist, { email: row.email });
      refreshAudience(artist);
    } else {
      const [current] = await db
        .select({ confirmedAt })
        .from(notificationSubscriptions)
        .where(match)
        .limit(1);
      if (!current?.confirmedAt) return reply('invalid');
    }
    return reply('confirmed', receipt);
  } catch (error) {
    await captureError('Fan confirmation failed', error);
    return reply('retry');
  }
}
