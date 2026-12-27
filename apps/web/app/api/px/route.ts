import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { acquisitionJourneys } from '@/lib/db/schema/acquisition';
import { pixelEvents } from '@/lib/db/schema/pixels';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { captureError } from '@/lib/error-tracking';
import { scheduleAfter } from '@/lib/next/schedule-after';
import {
  toRecordedAddress,
  toRecordedReferrer,
} from '@/lib/privacy/recorded-address';
import { isYoungAudienceProfile } from '@/lib/profile/public-profile-access';
import { createRateLimitHeaders, publicVisitLimiter } from '@/lib/rate-limit';
import { ensureClaimRetargetingCreatives } from '@/lib/retargeting/claim-creatives';
import { forwardEvent } from '@/lib/tracking/forwarding';
import { claimTrafficWrite } from '@/lib/traffic/write-dedupe';
import { detectBot, recordAnonymousBotMetric } from '@/lib/utils/bot-detection';
import { extractClientIP } from '@/lib/utils/ip-extraction';
import { logger } from '@/lib/utils/logger';
import { pixelEventPayloadSchema } from '@/lib/validation/schemas';

export const runtime = 'nodejs';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
} as const;

function getClaimRetargetingLink(pageUrl: string | undefined): string | null {
  if (!pageUrl) return null;

  try {
    // Support both absolute URLs and relative paths (e.g. "/user/claim?token=abc")
    const parsed = new URL(pageUrl, 'https://example.invalid');
    const token = parsed.searchParams.get('token');
    const pathParts = parsed.pathname.split('/').filter(Boolean);

    if (pathParts.length !== 2 || pathParts[1] !== 'claim' || !token) {
      return null;
    }

    return `${parsed.pathname}?token=${encodeURIComponent(token)}`;
  } catch {
    return null;
  }
}

/**
 * Hash an IP address for privacy-preserving storage
 * We store the hash, not the raw IP
 */
function hashIP(ip: string): string {
  return crypto.createHash('sha256').update(`jovie-px:${ip}`).digest('hex');
}

/**
 * POST /api/px
 *
 * Lightweight pixel event ingestion endpoint.
 * Events are stored and queued for server-side forwarding to:
 * 1. Jovie's own marketing pixels
 * 2. Creator's configured pixels (Facebook CAPI, Google MP, TikTok Events API)
 */
export async function POST(request: NextRequest) {
  try {
    // Extract client IP for rate limiting and hashing
    const clientIP = extractClientIP(request.headers);

    // Reject known automated traffic before consuming a durable Redis command.
    const botResult = detectBot(request, '/api/px');
    if (botResult.isBot) {
      recordAnonymousBotMetric(botResult, 'pixel');
      return NextResponse.json(
        { success: true, filtered: true },
        { headers: NO_STORE_HEADERS }
      );
    }

    // Every browser sends a User-Agent on a beacon fetch. An empty one is an
    // unattributed automated write: it cannot be forwarded to an ad platform
    // and would only cost a render plus an insert (JOV billing).
    if (!request.headers.get('user-agent')?.trim()) {
      return NextResponse.json(
        { success: true, filtered: true },
        { headers: NO_STORE_HEADERS }
      );
    }

    // Public rate limiting check (per-IP) - use 'visit' limiter for pixel events
    const rateLimitResult = await publicVisitLimiter.limit(clientIP);
    if (!rateLimitResult.success) {
      // Pixel ingestion is best-effort. Return a silent success instead of a
      // 429 so browser-based audits do not report console noise for retries.
      return new NextResponse(null, {
        status: 204,
        headers: {
          ...NO_STORE_HEADERS,
          ...createRateLimitHeaders(rateLimitResult),
        },
      });
    }

    // Parse request body
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    // Validate payload
    const parsed = pixelEventPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid payload', details: parsed.error.flatten() },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const {
      profileId,
      sessionId,
      acquisitionId,
      eventType,
      eventData,
      consent,
      referrer,
      pageUrl,
    } = parsed.data;

    // Collapse a re-fired beacon into one row. `sendBeacon` has no delivery
    // receipt, so callers (and the mutation fallback in JoviePixel) can send the
    // same event twice within a minute; the second write is dropped before the
    // profile read and the insert it would otherwise pay for. Tradeoff: a real
    // second event of the same type on the same page inside the window is lost.
    const claim = await claimTrafficWrite([
      'px',
      profileId,
      sessionId,
      eventType,
      pageUrl ?? '',
      consent ? 'consented' : 'anonymous',
    ]);
    if (claim === 'duplicate') {
      return NextResponse.json(
        { success: true },
        { headers: NO_STORE_HEADERS }
      );
    }

    // Validate profile exists and is public
    const [profile] = await db
      .select({
        id: creatorProfiles.id,
        isPublic: creatorProfiles.isPublic,
        username: creatorProfiles.username,
        settings: creatorProfiles.settings,
      })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, profileId))
      .limit(1);

    if (!profile) {
      return NextResponse.json(
        { error: 'Profile not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    if (!profile.isPublic) {
      return NextResponse.json(
        { error: 'Profile is not public' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    if (isYoungAudienceProfile(profile.settings)) {
      return NextResponse.json(
        { success: true, suppressed: 'young_audience' },
        { headers: NO_STORE_HEADERS }
      );
    }

    // Get user agent
    const userAgent = request.headers.get('user-agent') || undefined;

    // Store both raw IP (for ad platform forwarding) and hash (for analytics)
    // Raw IP is required by Facebook CAPI and TikTok Events API for user matching
    const ipHash = hashIP(clientIP);

    // Stored and forwarded to ad platforms, so never the raw address.
    const recordedReferrer = toRecordedReferrer(referrer);
    const enrichedEventData = {
      ...eventData,
      referrer: recordedReferrer,
      pageUrl: toRecordedAddress(pageUrl, { keepAdClickIds: true }),
      utmSource: eventData?.utm_source,
      utmMedium: eventData?.utm_medium,
      utmCampaign: eventData?.utm_campaign,
      utmTerm: eventData?.utm_term,
      utmContent: eventData?.utm_content,
    };

    if (consent && acquisitionId) {
      await db
        .insert(acquisitionJourneys)
        .values({
          id: acquisitionId,
          consentState: 'analytics_allowed',
          capturedAt: new Date(),
          firstTouch: {
            source: eventData?.utm_source,
            medium: eventData?.utm_medium,
            campaign: eventData?.utm_campaign,
            term: eventData?.utm_term,
            content: eventData?.utm_content,
            referrer: recordedReferrer,
            landingPath: toRecordedAddress(pageUrl),
          },
        })
        .onConflictDoNothing();
    }

    // Insert pixel event and get it back for immediate forwarding
    const [insertedEvent] = await db
      .insert(pixelEvents)
      .values({
        profileId,
        sessionId,
        ...(consent && acquisitionId ? { acquisitionId } : {}),
        eventType,
        eventData: enrichedEventData,
        consentGiven: consent,
        clientIp: clientIP, // Raw IP for ad platform forwarding (Facebook CAPI, TikTok Events API)
        ipHash, // Hashed IP for analytics
        userAgent,
        forwardingStatus: {},
        forwardAt: new Date(),
      })
      .returning();

    // Forward to ad platforms after sending response (non-blocking).
    // On failure, the event stays in DB for retry by the cron job.
    if (insertedEvent) {
      scheduleAfter(async () => {
        try {
          const claimLink =
            eventType === 'page_view' ? getClaimRetargetingLink(pageUrl) : null;

          if (claimLink) {
            // Validate that the claim link's username matches the profile
            // being acted on to prevent cross-profile creative generation
            const claimPathParts = claimLink
              .split('?')[0]
              ?.split('/')
              .filter(Boolean);
            const claimUsername = claimPathParts?.[0];

            if (claimUsername && claimUsername === profile.username) {
              await ensureClaimRetargetingCreatives({
                profileId,
                username: profile.username,
                claimLink,
              });
            } else {
              logger.warn('[Pixel] Claim link username mismatch', {
                expected: profile.username,
                got: claimUsername,
                profileId,
              });
            }
          }

          await forwardEvent(insertedEvent);
        } catch (error) {
          logger.error('[Pixel] After-response forwarding failed', {
            eventId: insertedEvent.id,
            error,
          });
        }
      });
    }

    return NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    logger.error('[Pixel] Error recording event', error);
    await captureError('Pixel tracking failed', error, {
      route: '/api/px',
      method: 'POST',
    });
    return NextResponse.json(
      { error: 'Failed to record event' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

/**
 * OPTIONS - CORS preflight
 *
 * Intentionally allows all origins (`*`) because this is a public tracking
 * pixel endpoint designed for cross-origin embedding on creator websites.
 * No credentials or sensitive data are involved. Rate limiting and input
 * validation are enforced on the POST handler.
 */
export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    },
  });
}
