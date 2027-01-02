import { sql as drizzleSql, eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import {
  createFingerprint,
  mergeAudienceTags,
  trafficTags,
} from '@/app/api/audience/lib/audience-utils';
import { isSmartLinkCrawler } from '@/lib/analytics/smart-link-admission';
import { browserKey, returningFan } from '@/lib/audience/browser-key';
import {
  anonymousVisitor,
  audienceMemberInProfile,
  visitorKey,
} from '@/lib/audience/member-scope';
import { recordAudienceEvent } from '@/lib/audience/record-audience-event';
import { appendSourceLinkCode } from '@/lib/audience/source-link-code';
import { appendSourceUtmParams } from '@/lib/audience/source-links';
import {
  COOKIE_BANNER_REQUIRED_COOKIE,
  isCookieBannerRequired,
} from '@/lib/cookies/consent-regions';
import {
  CONSENT_COOKIE_NAME,
  hasServerMarketingConsent,
  parseConsentCookieValue,
  TRACKING_CONSENT_COOKIE_NAME,
} from '@/lib/cookies/consent-state';
import { db } from '@/lib/db';
import {
  audienceMembers,
  audienceSourceLinks,
} from '@/lib/db/schema/analytics';
import { captureError } from '@/lib/error-tracking';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import { scheduleAfter } from '@/lib/next/schedule-after';
import { publicClickLimiter } from '@/lib/rate-limit';
import { detectBot, recordAnonymousBotMetric } from '@/lib/utils/bot-detection';
import { extractClientIP } from '@/lib/utils/ip-extraction';
import { validateSocialLinkUrl } from '@/lib/utils/url-validation';

export const runtime = 'nodejs';

function inferDeviceType(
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

function isSafeRedirectDestination(url: string): boolean {
  const validation = validateSocialLinkUrl(url);
  if (!validation.valid) {
    return false;
  }

  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return false;
    }

    return !url.toLowerCase().includes('javascript:');
  } catch {
    return false;
  }
}

function resolveObjectType(
  destinationKind: string | null
): 'tour_date' | 'release' | 'profile' | 'external_url' {
  switch (destinationKind) {
    case 'tour_date':
      return 'tour_date';
    case 'release':
      return 'release';
    case 'profile':
      return 'profile';
    default:
      return 'external_url';
  }
}

function resolveSourceKind(
  sourceType: string
): 'qr' | 'wallet_pass' | 'short_link' {
  if (sourceType === 'qr') return 'qr';
  if (sourceType === 'wallet_pass') return 'wallet_pass';
  return 'short_link';
}

async function resolveAudienceMemberId(
  tx: Parameters<Parameters<typeof withSystemIngestionSession>[0]>[0],
  input: {
    readonly creatorProfileId: string;
    readonly fingerprint: string;
    readonly browserHash: string | null;
    readonly isBot: boolean;
    readonly trafficTags: string[];
    readonly userAgent: string | null;
    readonly geoCity: string | null;
    readonly geoCountry: string | null;
  }
): Promise<string> {
  const now = new Date();
  const tags = input.trafficTags;
  const fan = await returningFan(tx, input.creatorProfileId, input.browserHash);
  const [inserted] = fan
    ? []
    : await tx
        .insert(audienceMembers)
        .values({
          creatorProfileId: input.creatorProfileId,
          fingerprint: visitorKey(input.creatorProfileId, input.fingerprint),
          type: 'anonymous',
          displayName: 'Visitor',
          firstSeenAt: now,
          lastSeenAt: now,
          // A redirect is a scan. Only the destination profile can report an arrival.
          engagementScore: input.isBot ? 0 : 1,
          intentLevel: 'low',
          geoCity: input.geoCity,
          geoCountry: input.geoCountry,
          deviceType: inferDeviceType(input.userAgent),
          referrerHistory: [],
          latestActions: [],
          tags,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing({
          target: [
            audienceMembers.creatorProfileId,
            audienceMembers.fingerprint,
          ],
        })
        .returning({
          id: audienceMembers.id,
          tags: audienceMembers.tags,
          engagementScore: audienceMembers.engagementScore,
        });

  if (inserted) return inserted.id;

  const [existing] = await tx
    .select({
      id: audienceMembers.id,
      tags: audienceMembers.tags,
      engagementScore: audienceMembers.engagementScore,
    })
    .from(audienceMembers)
    .where(
      fan
        ? audienceMemberInProfile(fan, input.creatorProfileId)
        : anonymousVisitor(input.creatorProfileId, input.fingerprint)
    )
    .limit(1);

  if (!existing) {
    throw new Error('Unable to resolve audience member for source scan');
  }

  const mergedTags = mergeAudienceTags(existing.tags, tags);
  const isBotMember = mergedTags.includes('bot');
  await tx
    .update(audienceMembers)
    .set({
      lastSeenAt: now,
      updatedAt: now,
      engagementScore: isBotMember
        ? existing.engagementScore
        : existing.engagementScore + 1,
      geoCity: input.geoCity,
      geoCountry: input.geoCountry,
      deviceType: inferDeviceType(input.userAgent),
      tags: mergedTags,
    })
    .where(eq(audienceMembers.id, existing.id));

  return existing.id;
}

export async function GET(
  request: NextRequest,
  { params }: { readonly params: Promise<{ readonly code: string }> }
) {
  const { code } = await params;
  try {
    const [sourceLink] = await db
      .select()
      .from(audienceSourceLinks)
      .where(eq(audienceSourceLinks.code, code))
      .limit(1);

    if (!sourceLink || sourceLink.archivedAt) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    if (!isSafeRedirectDestination(sourceLink.destinationUrl)) {
      throw new Error('Unsafe source link destination URL');
    }

    const destinationUrl = appendSourceLinkCode(
      appendSourceUtmParams(sourceLink.destinationUrl, sourceLink.utmParams),
      sourceLink
    );
    const clientIP = extractClientIP(request.headers);
    const userAgent = request.headers.get('user-agent');
    const botDetection = detectBot(request, '/s/[code]');
    // Instagram/WhatsApp/Facebook in-app browsers carry Meta product tokens the
    // shared detector flags as bots; those are real fans, not crawlers, so only
    // genuine crawlers skip analytics (same admission rule as /r/[slug]).
    const isCrawler = isSmartLinkCrawler(botDetection);
    if (isCrawler) {
      recordAnonymousBotMetric(botDetection, 'redirect');
      return NextResponse.redirect(destinationUrl, { status: 302 });
    }

    // Rate limit + analytics after the 302 flush — never before Location.
    const geoCity = request.headers.get('x-vercel-ip-city');
    const geoCountry =
      request.headers.get('x-vercel-ip-country') ??
      request.headers.get('cf-ipcountry');
    const geoRegion = request.headers.get('x-vercel-ip-country-region');
    const requiresCookieConsent =
      request.cookies?.get(COOKIE_BANNER_REQUIRED_COOKIE)?.value === '1' ||
      isCookieBannerRequired(geoCountry, geoRegion);
    const consent = parseConsentCookieValue(
      request.cookies?.get(CONSENT_COOKIE_NAME)?.value
    );
    // Same semantics as /api/track (see hasServerMarketingConsent).
    const hasMarketingConsent = hasServerMarketingConsent({
      consent,
      requiresCookieConsent,
      secGpc: request.headers.get('sec-gpc'),
      trackingConsent: request.cookies?.get(TRACKING_CONSENT_COOKIE_NAME)
        ?.value,
    });

    scheduleAfter(async () => {
      try {
        const rateLimitResult = await publicClickLimiter.limit(clientIP);
        if (!rateLimitResult.success) return;

        await withSystemIngestionSession(async tx => {
          await tx
            .update(audienceSourceLinks)
            .set({
              scanCount: drizzleSql`${audienceSourceLinks.scanCount} + 1`,
              lastScannedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(audienceSourceLinks.id, sourceLink.id));

          if (!hasMarketingConsent) return;

          const audienceMemberId = await resolveAudienceMemberId(tx, {
            creatorProfileId: sourceLink.creatorProfileId,
            browserHash: browserKey(request, sourceLink.creatorProfileId),
            fingerprint: createFingerprint(clientIP, userAgent),
            isBot: isCrawler,
            trafficTags: trafficTags(botDetection),
            userAgent,
            geoCity,
            geoCountry,
          });

          await recordAudienceEvent(tx, {
            creatorProfileId: sourceLink.creatorProfileId,
            audienceMemberId,
            eventType: 'source_scanned',
            verb: 'scanned',
            confidence: 'observed',
            sourceKind: resolveSourceKind(sourceLink.sourceType),
            sourceLabel: sourceLink.name,
            sourceLinkId: sourceLink.id,
            objectType: resolveObjectType(sourceLink.destinationKind),
            objectId: sourceLink.destinationId,
            objectLabel:
              typeof sourceLink.metadata?.objectLabel === 'string'
                ? sourceLink.metadata.objectLabel
                : null,
            properties: {
              code: sourceLink.code,
              destinationUrl,
              utmParams: sourceLink.utmParams,
            },
          });
        });
      } catch (analyticsError) {
        await captureError('Source link analytics failed', analyticsError, {
          route: '/s/[code]',
          code,
          sourceLinkId: sourceLink.id,
        }).catch(() => undefined);
      }
    });

    return NextResponse.redirect(destinationUrl, { status: 302 });
  } catch (error) {
    await captureError('Source link redirect failed', error, {
      route: '/s/[code]',
      code,
    });
    return NextResponse.json({ error: 'Unable to redirect' }, { status: 500 });
  }
}
