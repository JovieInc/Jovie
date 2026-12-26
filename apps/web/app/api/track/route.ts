import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import type { AudienceSourceType } from '@/lib/audience/activity-types';
import { browserKey, returningFan } from '@/lib/audience/browser-key';
import {
  resolveAudienceClickEventType,
  resolveAudienceClickObjectType,
  resolveAudienceClickVerb,
} from '@/lib/audience/click-event-helpers';
import {
  anonymousVisitor,
  audienceMemberInProfile,
  visitorKey,
} from '@/lib/audience/member-scope';
import { recordAudienceEvent } from '@/lib/audience/record-audience-event';
import { permitsAudienceTracking } from '@/lib/audience/visit-consent';
import { db } from '@/lib/db';
import { audienceMembers, clickEvents } from '@/lib/db/schema/analytics';
import { socialLinks } from '@/lib/db/schema/links';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import {
  trackingClicksLimiter,
  trackingIpClicksLimiter,
} from '@/lib/rate-limit';
import { trackingLimiterResponse } from '@/lib/rate-limit/tracking-outage';
import { resolveSyntheticPassageToken } from '@/lib/synthetic/passage-token.server';
import {
  classifySyntheticClick,
  SYNTHETIC_CLICK_TAG,
} from '@/lib/synthetic/smartlink-click';
import { detectPlatformFromUA } from '@/lib/utils';
import { detectBot } from '@/lib/utils/bot-detection';
import { extractClientIP } from '@/lib/utils/ip-extraction';
import {
  createFingerprint,
  deriveIntentLevel,
  getActionWeight,
  mergeAudienceTags,
  resolveAudienceIntent,
  trafficTags,
} from '../audience/lib/audience-utils';
import { recordSmartLinkTap } from './smart-link';
import { validateTrackRequest } from './validation';

/**
 * Anonymize an IP address for privacy:
 * - IPv4: zero last octet (e.g. "1.2.3.4" → "1.2.3.0")
 * - IPv6: truncate last 80 bits (zero last 5 groups)
 */
function anonymizeIp(ip: string): string {
  if (ip.includes(':')) {
    // IPv6: split on '::' once, expand the gap to fill 8 groups, zero last 5
    const [left, right = ''] = ip.split('::');
    const leftParts = left ? left.split(':') : [];
    const rightParts = right ? right.split(':') : [];
    const missing = 8 - leftParts.length - rightParts.length;
    const full = [
      ...leftParts,
      ...new Array(Math.max(0, missing)).fill('0000'),
      ...rightParts,
    ];
    return full.slice(0, 3).concat(['0', '0', '0', '0', '0']).join(':');
  }
  // IPv4: zero last octet
  const parts = ip.split('.');
  if (parts.length === 4) {
    parts[3] = '0';
    return parts.join('.');
  }
  return '0.0.0.0';
}

export const dynamic = 'force-dynamic';

export const runtime = 'nodejs';

function externalReferrer(request: NextRequest): string | undefined {
  const raw = request.headers.get('referer');
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.hostname === new URL(request.url).hostname) return undefined;
    url.searchParams.delete('key');
    url.hash = '';
    return url.href;
  } catch {
    return undefined;
  }
}

function inferAudienceDeviceType(
  userAgent: string | null
): 'mobile' | 'desktop' | 'tablet' | 'unknown' {
  if (!userAgent) return 'unknown';
  const ua = userAgent.toLowerCase();
  if (ua.includes('ipad') || ua.includes('tablet')) return 'tablet';
  if (ua.includes('mobi') || ua.includes('iphone') || ua.includes('android')) {
    return 'mobile';
  }
  return 'desktop';
}

// ---------------------------------------------------------------------------
// Attribution helpers
// ---------------------------------------------------------------------------

/**
 * Derive retargeting attribution source from UTM params.
 * Returns null when UTM params don't match a known retargeting pattern.
 */
function deriveAttributionSource(
  utmParams: { utm_source?: string; utm_medium?: string } | null | undefined
): string | null {
  if (!utmParams?.utm_source || utmParams.utm_medium !== 'retargeting')
    return null;
  const src = utmParams.utm_source.toLowerCase();
  if (src === 'meta' || src === 'facebook') return 'retargeting_meta';
  if (src === 'google') return 'retargeting_google';
  if (src === 'tiktok') return 'retargeting_tiktok';
  return null;
}

// Audience member select columns — shared between insert-returning and fallback select
const AUDIENCE_MEMBER_COLUMNS = {
  id: audienceMembers.id,
  visits: audienceMembers.visits,
  engagementScore: audienceMembers.engagementScore,
  latestActions: audienceMembers.latestActions,
  geoCity: audienceMembers.geoCity,
  geoCountry: audienceMembers.geoCountry,
  deviceType: audienceMembers.deviceType,
  attributionSource: audienceMembers.attributionSource,
  tags: audienceMembers.tags,
} as const;

async function upsertAudienceMember(
  tx: Parameters<Parameters<typeof withSystemIngestionSession>[0]>[0],
  opts: {
    profileId: string;
    fingerprint: string;
    browserHash: string | null;
    audienceDeviceType: 'mobile' | 'desktop' | 'tablet' | 'unknown';
    referrer: string | undefined;
    geoCity: string | undefined;
    geoCountry: string | undefined;
    utmParams: Record<string, string> | null | undefined;
    linkType: string;
    target: string;
    trafficTags: string[];
  }
): Promise<string> {
  const attribution = deriveAttributionSource(opts.utmParams);
  const audienceTags = opts.trafficTags;

  const fan = await returningFan(tx, opts.profileId, opts.browserHash);
  const [insertedMember] = fan
    ? []
    : await tx
        .insert(audienceMembers)
        .values({
          creatorProfileId: opts.profileId,
          fingerprint: visitorKey(opts.profileId, opts.fingerprint),
          type: 'anonymous',
          displayName: 'Visitor',
          firstSeenAt: new Date(),
          lastSeenAt: new Date(),
          visits: 0,
          engagementScore: 0,
          intentLevel: 'low',
          deviceType: opts.audienceDeviceType,
          referrerHistory: opts.referrer
            ? [
                {
                  url: opts.referrer.trim(),
                  timestamp: new Date().toISOString(),
                },
              ]
            : [],
          latestActions: [],
          geoCity: opts.geoCity ?? null,
          geoCountry: opts.geoCountry ?? null,
          tags: audienceTags,
          ...(attribution ? { attributionSource: attribution } : {}),
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        .onConflictDoNothing({
          target: [
            audienceMembers.creatorProfileId,
            audienceMembers.fingerprint,
          ],
        })
        .returning(AUDIENCE_MEMBER_COLUMNS);

  const resolvedMember =
    insertedMember ??
    (
      await tx
        .select(AUDIENCE_MEMBER_COLUMNS)
        .from(audienceMembers)
        .where(
          fan
            ? audienceMemberInProfile(fan, opts.profileId)
            : anonymousVisitor(opts.profileId, opts.fingerprint)
        )
        .limit(1)
    )?.[0];

  if (!resolvedMember) {
    throw new Error('Unable to resolve audience member');
  }

  const now = new Date();
  const existingActionCount = Array.isArray(resolvedMember.latestActions)
    ? resolvedMember.latestActions.length
    : 0;
  const actionCount = Math.min(existingActionCount + 1, 5);
  const weight = getActionWeight(opts.linkType);
  const tags = mergeAudienceTags(resolvedMember.tags, audienceTags);
  const isBotMember = tags.includes('bot');
  const updatedScore = isBotMember
    ? (resolvedMember.engagementScore ?? 0)
    : (resolvedMember.engagementScore ?? 0) + weight;
  const intentLevel = isBotMember
    ? 'low'
    : deriveIntentLevel(resolvedMember.visits ?? 0, actionCount);

  await tx
    .update(audienceMembers)
    .set({
      lastSeenAt: now,
      updatedAt: now,
      engagementScore: updatedScore,
      intentLevel: resolveAudienceIntent(intentLevel, tags),
      deviceType: opts.audienceDeviceType,
      geoCity: opts.geoCity ?? resolvedMember.geoCity ?? null,
      geoCountry: opts.geoCountry ?? resolvedMember.geoCountry ?? null,
      tags,
      ...(attribution && !resolvedMember.attributionSource
        ? { attributionSource: attribution }
        : {}),
    })
    .where(eq(audienceMembers.id, resolvedMember.id));

  return resolvedMember.id;
}

function getRawTipAmount(
  context: Record<string, unknown> | undefined
): number | undefined {
  if (typeof context?.tipAmountCents === 'number')
    return context.tipAmountCents;
  if (typeof context?.tipAmount === 'number')
    return Math.round(context.tipAmount * 100);
  return undefined;
}

function buildClickMetadata(
  target: string,
  resolvedSource: string | undefined,
  context: Record<string, unknown> | undefined,
  utmParams: Record<string, string> | null | undefined,
  linkType: string
): Record<string, unknown> {
  const metadata: Record<string, unknown> = {
    target,
    ...(resolvedSource ? { source: resolvedSource } : {}),
    ...(context?.contentType ? { contentType: context.contentType } : {}),
    ...(context?.contentId ? { contentId: context.contentId } : {}),
    ...(context?.provider ? { provider: context.provider } : {}),
    ...(context?.smartLinkPath ? { smartLinkPath: context.smartLinkPath } : {}),
    ...(context?.smartLinkSlug ? { smartLinkSlug: context.smartLinkSlug } : {}),
  };
  if (utmParams) {
    metadata.utmParams = utmParams;
  }
  const rawTipAmount = getRawTipAmount(context);
  if (
    linkType === 'tip' &&
    typeof rawTipAmount === 'number' &&
    rawTipAmount > 0
  ) {
    metadata.tipAmountCents = rawTipAmount;
  }
  return metadata;
}

function resolveTrackSourceKind(
  resolvedSource: string | undefined
): AudienceSourceType | null {
  if (resolvedSource === 'qr') return 'qr';
  if (resolvedSource === 'short_link') return 'short_link';
  if (resolvedSource === 'utm') return 'utm';
  if (resolvedSource === 'referrer') return 'referrer';
  if (resolvedSource === 'social') return 'social';
  if (resolvedSource === 'email') return 'email';
  if (resolvedSource === 'sms') return 'sms';
  if (resolvedSource === 'direct') return 'direct';
  if (resolvedSource === 'unknown') return 'unknown';
  return null;
}

function formatTrackSourceLabel(source: string): string {
  return source
    .split(/[_-]+/)
    .filter(Boolean)
    .map(segment =>
      segment.length <= 3
        ? segment.toUpperCase()
        : `${segment[0]?.toUpperCase() ?? ''}${segment.slice(1)}`
    )
    .join(' ');
}

function resolveTrackSourceLabel(
  resolvedSource: string | undefined
): string | undefined {
  if (!resolvedSource) return undefined;
  if (resolvedSource === 'qr') return 'QR Code';
  if (resolvedSource === 'short_link') return 'Short Link';
  if (resolvedSource === 'utm') return 'UTM Campaign';
  if (resolvedSource === 'preferred_dsp') return 'Preferred DSP';
  if (resolvedSource === 'sounds') return 'Sounds Page';
  if (resolvedSource === 'link') return 'Short Link';
  if (resolvedSource === 'redirect') return 'Redirect';
  return formatTrackSourceLabel(resolvedSource);
}

export async function POST(request: NextRequest) {
  try {
    // Rate limiting: Check IP-based rate limit for track events.
    // Tracking is optionalDrop: durable Redis when healthy; on outage drop the
    // beacon (ack without write) instead of 429/memory fallback (SEC-04).
    const ipAddress = extractClientIP(request.headers);
    const rateLimitResult = await trackingIpClicksLimiter.limit(ipAddress);
    const ipDenied = trackingLimiterResponse(rateLimitResult, {
      dropBody: { success: true, dropped: true },
      throttleBody: {
        error: 'Too many tracking requests. Please try again later.',
      },
    });
    if (ipDenied) {
      return ipDenied;
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (body && typeof body === 'object' && 'smartLinkViewId' in body) {
      const accepted = await recordSmartLinkTap(request, body);
      // A claimed release may offer more services than the original link.
      // A missing or stale view must never suppress the profile's own click.
      if ('handle' in body && body.handle === null) {
        return NextResponse.json(
          accepted ? { success: true } : { success: true, dropped: true },
          { headers: NO_STORE_HEADERS }
        );
      }
    }

    // Validate request using extracted validation module
    const validationResult = validateTrackRequest(body);
    if ('error' in validationResult) {
      return NextResponse.json(
        { error: validationResult.error.error },
        { status: validationResult.error.status, headers: NO_STORE_HEADERS }
      );
    }

    const {
      handle,
      linkType,
      target,
      linkId,
      source: resolvedSource,
      context,
      utmParams,
    } = validationResult.data;

    const userAgent = request.headers.get('user-agent');
    const platformDetected = detectPlatformFromUA(userAgent || undefined);
    const botDetection = detectBot(request, '/api/track');
    // Filter out self-referrals: the HTTP Referer header on same-origin fetch()
    // is the current page URL, not the external traffic source.
    const referrer = externalReferrer(request);
    const rawGeoCity = request.headers.get('x-vercel-ip-city') ?? undefined;
    const geoCity = rawGeoCity ? decodeURIComponent(rawGeoCity) : undefined;
    const geoCountry =
      request.headers.get('x-vercel-ip-country') ??
      request.headers.get('cf-ipcountry') ??
      undefined;
    const audienceDeviceType = inferAudienceDeviceType(userAgent);
    const hasMarketingConsent = permitsAudienceTracking(request);

    // Without marketing consent: anonymize IP and use generic fingerprint.
    // With consent: full behavior (store real IP, create audience members).
    const effectiveIp = hasMarketingConsent
      ? ipAddress
      : anonymizeIp(ipAddress);
    const fingerprint = hasMarketingConsent
      ? createFingerprint(ipAddress, userAgent)
      : 'anonymous';

    const [profile] = await db
      .select({ id: creatorProfiles.id })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.usernameNormalized, handle.toLowerCase()))
      .limit(1);

    if (!profile) {
      return NextResponse.json(
        { error: 'Profile not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    // Per-creator bound: a distributed click-inflation attack rotates IPs and
    // stays under trackingIpClicksLimiter, so also meter by profile identity.
    // Matches the /api/audience/click creator limit (same limiter/prefix).
    const creatorRateLimit = await trackingClicksLimiter.limit(profile.id);
    const creatorDenied = trackingLimiterResponse(creatorRateLimit, {
      dropBody: { success: true, dropped: true },
      throttleBody: {
        error: 'Rate limit exceeded',
        reason: 'Creator rate limit exceeded',
      },
    });
    if (creatorDenied) {
      return creatorDenied;
    }

    // JOV-9625: a short-lived, single-use canary passage token (scope
    // smartlink_click) lets the production certification click a real
    // smartlink through this normal capture path while the click is tagged
    // synthetic and excluded from every customer metric. Absent or invalid
    // tokens change nothing: the click is classified exactly as for any
    // other visitor, and no error is ever surfaced for a bad token.
    const syntheticPassage = await resolveSyntheticPassageToken(
      request.headers,
      'smartlink_click',
      { consume: true }
    );
    const clickClassification = classifySyntheticClick(
      botDetection,
      syntheticPassage
    );

    // Monitoring probes keep their existing isBot rows for certification.
    if (
      clickClassification.isBot &&
      !clickClassification.synthetic &&
      clickClassification.reason !== 'self_declared_synthetic'
    ) {
      return NextResponse.json(
        { success: true, dropped: true },
        { headers: NO_STORE_HEADERS }
      );
    }

    // Audience member enrichment is valuable, but it cannot be allowed to make
    // a public click-tracking request fail. Keep it outside the click insert
    // transaction so a DB-shape or conflict error does not poison the click write.
    const enrich = hasMarketingConsent && !clickClassification.isBot;
    const audienceMemberId = enrich
      ? await withSystemIngestionSession(async tx =>
          upsertAudienceMember(tx, {
            profileId: profile.id,
            fingerprint,
            browserHash: browserKey(request, profile.id),
            audienceDeviceType,
            referrer,
            geoCity,
            geoCountry,
            utmParams,
            linkType,
            target,
            trafficTags: trafficTags(botDetection),
          })
        ).catch(async error => {
          await captureError('Track audience member upsert failed', error, {
            route: '/api/track',
            creatorProfileId: profile.id,
            handle,
            linkType,
          });
          return null;
        })
      : null;

    const trackingResult = await withSystemIngestionSession(async tx => {
      const metadata = buildClickMetadata(
        target,
        resolvedSource,
        context as Record<string, unknown> | undefined,
        utmParams,
        linkType
      );
      if (clickClassification.synthetic) {
        metadata.synthetic = SYNTHETIC_CLICK_TAG;
      }

      // Always record the click event (preserves link click counts),
      // but use the anonymized IP when marketing consent is absent.
      const [insertedClickEvent] = await tx
        .insert(clickEvents)
        .values({
          creatorProfileId: profile.id,
          linkType: linkType as 'listen' | 'social' | 'tip' | 'other',
          linkId: linkId || null,
          ipAddress: effectiveIp,
          userAgent,
          referrer,
          country: geoCountry,
          city: geoCity,
          deviceType: platformDetected,
          os: platformDetected === 'web' ? null : platformDetected,
          isBot: clickClassification.isBot,
          metadata,
          audienceMemberId,
        })
        .returning({ id: clickEvents.id });

      if (insertedClickEvent && audienceMemberId) {
        await recordAudienceEvent(tx, {
          creatorProfileId: profile.id,
          audienceMemberId,
          eventType: resolveAudienceClickEventType(linkType, context),
          verb: resolveAudienceClickVerb(linkType),
          confidence: 'observed',
          sourceKind: resolveTrackSourceKind(resolvedSource),
          sourceLabel: resolveTrackSourceLabel(resolvedSource),
          objectType: resolveAudienceClickObjectType(linkType, context),
          objectId: context?.contentId ?? linkId ?? null,
          objectLabel: context?.smartLinkSlug ?? target,
          clickEventId: insertedClickEvent.id,
          platform: context?.provider ?? target,
          properties: metadata,
        });
      }

      return { clickEvent: insertedClickEvent, audienceMemberId };
    });

    if (!trackingResult.clickEvent) {
      await captureError(
        'Failed to insert click event',
        new Error('Database insert returned no data'),
        {
          handle,
          linkType,
          creatorProfileId: profile.id,
        }
      );
      return NextResponse.json(
        { error: 'Failed to log click event' },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const success = NextResponse.json(
      { success: true, id: trackingResult.clickEvent.id },
      { headers: NO_STORE_HEADERS }
    );
    if (clickClassification.isBot) return success;

    // Synthetic certification clicks never inflate the public click counter.
    if (linkType === 'social' && linkId && !clickClassification.synthetic) {
      try {
        await db
          .update(socialLinks)
          .set({
            clicks: drizzleSql`${socialLinks.clicks} + 1`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(socialLinks.id, linkId),
              eq(socialLinks.creatorProfileId, profile.id)
            )
          );
      } catch (error) {
        // The event already committed, so acknowledge it even if the counter fails.
        await captureError('Failed to update social link click count', error, {
          route: '/api/track',
          creatorProfileId: profile.id,
          handle,
          linkId,
          linkType,
        }).catch(() => undefined);
      }
    }

    return success;
  } catch (error) {
    await captureError('Track API error', error, {
      route: '/api/track',
      method: 'POST',
    });
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
