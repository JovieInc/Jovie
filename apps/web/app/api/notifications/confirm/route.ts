import { and, eq, isNull } from 'drizzle-orm';
import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { recordFunnelStep } from '@/lib/analytics/signup-funnel.server';
import { db } from '@/lib/db';
import { notificationSubscriptions } from '@/lib/db/schema/analytics';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { fanConfirmed } from '@/lib/email/lifecycle/events';
import {
  generateSubscribeConfirmToken,
  verifySubscribeConfirmToken,
} from '@/lib/email/subscribe-confirm-token';
import { captureError } from '@/lib/error-tracking';
import { readArtistEmailReadyFromSettings } from '@/lib/notifications/artist-email';
import { syncAudienceAlertState } from '@/lib/notifications/audience-alert-state';
import { refreshAudience } from '@/lib/notifications/domain';
import { emailOtpVerifyLimiter } from '@/lib/notifications/email-otp-limiters';
import {
  generateSubscriptionManagementToken,
  SUBSCRIPTION_MANAGEMENT_COOKIE,
  SUBSCRIPTION_MANAGEMENT_TTL_SECONDS,
} from '@/lib/notifications/management-token';
import { detectInAppBrowser } from '@/lib/profile/one-right-thing/visitor-signals';
import { generalLimiter, getClientIP } from '@/lib/rate-limit';
import { getAccountMetricCohort } from '@/lib/utils/email';
import { createRateLimitedResponse } from '../route-helpers';

export const runtime = 'nodejs';

// Mail scanners follow links. New links go directly to the artist profile.
// Old, unbounded links cannot be safely upgraded into proof of consent.
export function GET(_request: NextRequest) {
  return new NextResponse(
    'This link has expired. Sign up again on the artist’s page for a new link.',
    {
      status: 410,
      headers: {
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      },
    }
  );
}

const input = z.object({
  action: z.enum(['confirm', 'status']),
  artist: z.string().uuid(),
  token: z.string().max(512),
});

function reply(
  state: 'invalid' | 'pending' | 'confirmed' | 'retry',
  receipt?: string,
  details?: { already?: boolean; email?: string; canShare?: boolean }
) {
  return NextResponse.json(
    { state, receipt, ...details },
    {
      status: state === 'invalid' ? 400 : state === 'retry' ? 503 : 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}

export async function POST(request: NextRequest) {
  if (
    ['purpose', 'sec-purpose'].some(header =>
      request.headers.get(header)?.toLowerCase().includes('prefetch')
    )
  )
    return reply('retry');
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
        source: notificationSubscriptions.source,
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
    if (row.confirmedAt) return reply('confirmed', receipt, { already: true });
    const budget = await emailOtpVerifyLimiter.limit(`${row.email}:${ip}`);
    if (!budget.success) return createRateLimitedResponse(budget);

    const currentSubscription = and(
      match,
      eq(notificationSubscriptions.email, row.email),
      eq(confirmationToken, row.key)
    );
    const [updated] = await db
      .update(notificationSubscriptions)
      .set({ confirmedAt: new Date() })
      .where(and(currentSubscription, isNull(confirmedAt)))
      .returning({ id: subscriptionId });
    if (updated) {
      const ua = request.headers.get('user-agent') ?? '';
      await recordFunnelStep({
        funnel: 'fan_subscribe',
        step: 'confirmed',
        ...(row.source === 'release_page' ? { surface: 'release' } : {}),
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
      await fanConfirmed(artist);
    } else {
      const [current] = await db
        .select({ confirmedAt })
        .from(notificationSubscriptions)
        .where(currentSubscription)
        .limit(1);
      if (!current?.confirmedAt) return reply('invalid');
      return reply('confirmed', receipt, { already: true });
    }
    // Only the request that transitioned this row proves control. Replays
    // and read-only status checks must never mint management credentials.
    const management = generateSubscriptionManagementToken(artist, row.email);
    const [profile] = await db
      .select({ settings: creatorProfiles.settings })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, artist))
      .limit(1);
    const response = reply('confirmed', receipt, {
      email: row.email,
      canShare:
        Boolean(management) &&
        readArtistEmailReadyFromSettings(profile?.settings),
    });
    if (management)
      response.cookies.set(SUBSCRIPTION_MANAGEMENT_COOKIE, management, {
        httpOnly: true,
        sameSite: 'lax',
        secure: true,
        maxAge: SUBSCRIPTION_MANAGEMENT_TTL_SECONDS,
        path: '/',
      });
    return response;
  } catch (error) {
    await captureError('Fan confirmation failed', error);
    return reply('retry');
  }
}
