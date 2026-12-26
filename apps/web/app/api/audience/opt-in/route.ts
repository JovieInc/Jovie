/**
 * Audience Marketing Opt-In API
 *
 * POST /api/audience/opt-in
 * Updates the marketing_opt_in flag for a tip audience member.
 * Requires a signed token to prevent unauthenticated manipulation.
 *
 * GET /api/audience/opt-in?token=...
 * Shows a confirmation form. Mail scanners can safely follow this link.
 * Token is HMAC-signed to prevent URL forgery.
 */

import { and, eq } from 'drizzle-orm';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { recordAudienceEvent } from '@/lib/audience/record-audience-event';
import { db } from '@/lib/db';
import { audienceMembers } from '@/lib/db/schema/analytics';
import { tipAudience } from '@/lib/db/schema/tip-audience';
import { verifyOptInToken } from '@/lib/email/opt-in-token';
import { captureError } from '@/lib/error-tracking';
import { publicArtist } from '@/lib/html/email-artist';
import { oldLink, openPage, page, retry } from '@/lib/html/email-message';
import { generalLimiter, getClientIP } from '@/lib/rate-limit';
import { logger } from '@/lib/utils/logger';

export const runtime = 'nodejs';

const optInBodySchema = z.object({
  token: z.string().min(1),
  optIn: z.boolean(),
});

async function applyOptIn(email: string, profileId: string, optIn: boolean) {
  const [existing] = await db
    .select({
      id: tipAudience.id,
      marketingOptIn: tipAudience.marketingOptIn,
    })
    .from(tipAudience)
    .where(
      and(eq(tipAudience.profileId, profileId), eq(tipAudience.email, email))
    )
    .limit(1);

  if (!existing) return null;

  const [updated] = await db
    .update(tipAudience)
    .set({ marketingOptIn: optIn, updatedAt: new Date() })
    .where(eq(tipAudience.id, existing.id))
    .returning({ id: tipAudience.id });
  if (updated && optIn && !existing.marketingOptIn) {
    const [member] = await db
      .select({ id: audienceMembers.id })
      .from(audienceMembers)
      .where(
        and(
          eq(audienceMembers.creatorProfileId, profileId),
          eq(audienceMembers.email, email)
        )
      )
      .limit(1);

    if (member) {
      try {
        await recordAudienceEvent(db, {
          creatorProfileId: profileId,
          audienceMemberId: member.id,
          eventType: 'subscription_created',
          verb: 'subscribed',
          confidence: 'verified',
          sourceKind: 'email',
          sourceLabel: 'Email',
          objectType: 'profile',
          objectId: profileId,
          objectLabel: 'Profile',
          properties: { email },
        });
      } catch (error) {
        logger.error('[audience] Failed to record subscription_created event', {
          email,
          profileId,
          error,
        });
        void captureError('opt-in audience event failed', error, {
          profileId,
          email,
        });
      }
    }
  }
  return updated ?? null;
}

/**
 * POST handler — JSON body with { token, optIn }
 */
export async function POST(req: NextRequest) {
  if (
    req.nextUrl.searchParams.has('token') &&
    !req.headers.get('content-type')?.includes('application/json')
  )
    return optInPage(req, true);
  try {
    const ip = getClientIP(req);
    const rl = await generalLimiter.limit(ip);
    if (!rl.success) {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
    }

    const body = await req.json();
    const parsed = optInBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid request body', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const verified = verifyOptInToken(parsed.data.token);
    if (!verified) {
      return NextResponse.json(
        { error: 'Invalid or expired token' },
        { status: 403 }
      );
    }

    const updated = await applyOptIn(
      verified.email,
      verified.profileId,
      parsed.data.optIn
    );
    if (!updated) {
      return NextResponse.json(
        { error: 'Audience member not found' },
        { status: 404 }
      );
    }

    logger.info('Tip audience opt-in updated', {
      profileId: verified.profileId,
      optIn: parsed.data.optIn,
      audienceId: updated.id,
    });

    return NextResponse.json({ success: true, optIn: parsed.data.optIn });
  } catch (error) {
    captureError('[audience] opt-in error', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export function GET(req: NextRequest) {
  return optInPage(req, false);
}
async function optInPage(req: NextRequest, submit: boolean) {
  try {
    const rl = await generalLimiter.limit(getClientIP(req));
    if (!rl.success) return retry(429, submit);
    const token = req.nextUrl.searchParams.get('token');
    if (!token) return oldLink();
    const verified = verifyOptInToken(token);
    if (!verified) return oldLink(403);
    const { email, profileId } = verified;
    const artist = await publicArtist(profileId);
    const message = artist
      ? `New music and shows from ${artist.name}`
      : 'New music and shows';
    const record = submit
      ? await applyOptIn(email, profileId, true)
      : (
          await db
            .select({ id: tipAudience.id })
            .from(tipAudience)
            .where(
              and(
                eq(tipAudience.profileId, profileId),
                eq(tipAudience.email, email)
              )
            )
            .limit(1)
        )[0];
    if (!record)
      return oldLink(
        404,
        artist,
        openPage(artist),
        'Sign up again on the page'
      );
    if (!submit)
      return page({
        title: 'Get Updates',
        message,
        primary: { label: 'Get Updates', submit: true },
        artist,
      });
    return page({
      title: 'You’re on the list',
      message,
      primary: openPage(artist),
      artist,
    });
  } catch (error) {
    void captureError('[audience] opt-in page error', error);
    return retry(500, submit);
  }
}
