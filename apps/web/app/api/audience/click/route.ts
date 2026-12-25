import { and, eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { shouldExcludeSelfByProfileId } from '@/lib/analytics/self-exclusion';
import {
  checkClickRateLimit,
  getRateLimitHeaders,
} from '@/lib/analytics/tracking-rate-limit';
import {
  isTrackingTokenEnabled,
  validateTrackingToken,
} from '@/lib/analytics/tracking-token';
import {
  resolveAudienceClickEventType,
  resolveAudienceClickObjectType,
  resolveAudienceClickVerb,
} from '@/lib/audience/click-event-helpers';
import {
  anonymousMember,
  audienceMemberInProfile,
  visitorKey,
} from '@/lib/audience/member-scope';
import { recordAudienceEvent } from '@/lib/audience/record-audience-event';
import { type DbOrTransaction, db } from '@/lib/db';
import { audienceMembers, clickEvents } from '@/lib/db/schema/analytics';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { captureError } from '@/lib/error-tracking';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import {
  createRateLimitHeaders,
  publicClickLimiter,
  rateLimitDenialMessage,
  rateLimitDenialStatus,
} from '@/lib/rate-limit';
import { detectBot, recordAnonymousBotMetric } from '@/lib/utils/bot-detection';
import { extractClientIP } from '@/lib/utils/ip-extraction';
import { logger } from '@/lib/utils/logger';
import { encryptIP } from '@/lib/utils/pii-encryption';
import { clickSchema } from '@/lib/validation/schemas';
import {
  createFingerprint,
  deriveIntentLevel,
  getActionWeight,
  mergeAudienceTags,
} from '../lib/audience-utils';

export const runtime = 'nodejs';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

type AudienceMemberRecord = {
  id: string;
  visits: number | null;
  engagementScore: number | null;
  latestActions: Record<string, unknown>[] | null;
  geoCity: string | null;
  geoCountry: string | null;
  deviceType: string | null;
  spotifyConnected: boolean | null;
  tags: string[] | null;
};

async function findAudienceMember(
  tx: DbOrTransaction,
  profileId: string,
  fingerprint: string,
  explicitId?: string
): Promise<AudienceMemberRecord | null> {
  if (explicitId) {
    const [result] = await tx
      .select({
        id: audienceMembers.id,
        visits: audienceMembers.visits,
        engagementScore: audienceMembers.engagementScore,
        latestActions: audienceMembers.latestActions,
        geoCity: audienceMembers.geoCity,
        geoCountry: audienceMembers.geoCountry,
        deviceType: audienceMembers.deviceType,
        spotifyConnected: audienceMembers.spotifyConnected,
        tags: audienceMembers.tags,
      })
      .from(audienceMembers)
      .where(
        and(anonymousMember(), audienceMemberInProfile(explicitId, profileId))
      )
      .limit(1);

    if (result) {
      return result;
    }
  }

  const [member] = await tx
    .select({
      id: audienceMembers.id,
      visits: audienceMembers.visits,
      engagementScore: audienceMembers.engagementScore,
      latestActions: audienceMembers.latestActions,
      geoCity: audienceMembers.geoCity,
      geoCountry: audienceMembers.geoCountry,
      deviceType: audienceMembers.deviceType,
      spotifyConnected: audienceMembers.spotifyConnected,
      tags: audienceMembers.tags,
    })
    .from(audienceMembers)
    .where(
      and(
        eq(audienceMembers.creatorProfileId, profileId),
        anonymousMember(),
        eq(audienceMembers.fingerprint, visitorKey(profileId, fingerprint))
      )
    )
    .limit(1);

  return member ?? null;
}

function resolveTipAmountCents(
  metadata: Record<string, unknown> | null | undefined,
  defaultCents = 500
): number {
  if (typeof metadata?.tipAmountCents === 'number')
    return metadata.tipAmountCents;
  if (typeof metadata?.tipAmount === 'number')
    return Math.round(metadata.tipAmount * 100);
  return defaultCents;
}

export async function POST(request: NextRequest) {
  try {
    // Extract client IP for rate limiting
    const clientIP = extractClientIP(request.headers);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const parsed = clickSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid click payload' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const {
      profileId,
      linkId,
      linkType,
      actionLabel,
      platform,
      ipAddress,
      userAgent,
      referrer,
      city,
      country,
      deviceType,
      os,
      browser,
      metadata,
      audienceMemberId,
      trackingToken,
    } = parsed.data;

    // Validate tracking token if enabled
    if (isTrackingTokenEnabled()) {
      const tokenValidation = validateTrackingToken(trackingToken, profileId);
      if (!tokenValidation.valid) {
        return NextResponse.json(
          { error: 'Invalid tracking token', reason: tokenValidation.error },
          { status: 401, headers: NO_STORE_HEADERS }
        );
      }
    }

    // Resolve IP address from body or headers
    const resolvedIP = ipAddress ?? clientIP ?? undefined;
    const preliminaryBotDetection = detectBot(request, '/api/audience/click', {
      userAgent,
    });

    if (preliminaryBotDetection.isBot) {
      recordAnonymousBotMetric(preliminaryBotDetection, 'audience_click');
      return NextResponse.json(
        { success: true, filtered: true },
        { headers: NO_STORE_HEADERS }
      );
    }

    const ipRateLimitResult = await publicClickLimiter.limit(clientIP);
    if (!ipRateLimitResult.success) {
      // Distinguish backend unavailability from genuine exhaustion so an
      // outage is never mislabeled as a 429 (JOV-5132 WS3).
      if (ipRateLimitResult.unavailable) {
        return NextResponse.json(
          {
            error: rateLimitDenialMessage(
              ipRateLimitResult,
              'Rate limit exceeded',
              'Click tracking is temporarily unavailable.'
            ),
            reason: ipRateLimitResult.reason,
          },
          {
            status: rateLimitDenialStatus(ipRateLimitResult),
            headers: {
              ...NO_STORE_HEADERS,
              ...createRateLimitHeaders(ipRateLimitResult),
            },
          }
        );
      }
      const retryAfterSeconds = Math.ceil(
        (ipRateLimitResult.reset.getTime() - Date.now()) / 1000
      );
      return NextResponse.json(
        { error: 'Rate limit exceeded' },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            'Retry-After': String(Math.max(retryAfterSeconds, 1)),
            'X-RateLimit-Limit': String(ipRateLimitResult.limit),
            'X-RateLimit-Remaining': String(ipRateLimitResult.remaining),
          },
        }
      );
    }

    const rateLimitResult = await checkClickRateLimit(profileId, resolvedIP);
    if (!rateLimitResult.success) {
      if (rateLimitResult.unavailable) {
        return NextResponse.json(
          {
            error: rateLimitDenialMessage(
              rateLimitResult,
              'Rate limit exceeded',
              'Click tracking is temporarily unavailable.'
            ),
            reason: rateLimitResult.reason,
          },
          {
            status: rateLimitDenialStatus(rateLimitResult),
            headers: {
              ...NO_STORE_HEADERS,
              ...getRateLimitHeaders(rateLimitResult),
            },
          }
        );
      }
      return NextResponse.json(
        { error: 'Rate limit exceeded', reason: rateLimitResult.reason },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            ...getRateLimitHeaders(rateLimitResult),
          },
        }
      );
    }

    // Validate profile exists AND is public before recording
    const [profile] = await db
      .select({ id: creatorProfiles.id, isPublic: creatorProfiles.isPublic })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, profileId))
      .limit(1);

    if (!profile) {
      return NextResponse.json(
        { error: 'Creator profile not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    // Only record clicks for public profiles
    if (!profile.isPublic) {
      return NextResponse.json(
        { error: 'Profile is not public' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    // Exclude authenticated owner self-clicks from audience analytics
    if (await shouldExcludeSelfByProfileId(profileId)) {
      return NextResponse.json(
        { success: true, fingerprint: 'self-filtered' },
        { headers: NO_STORE_HEADERS }
      );
    }

    const fingerprint = createFingerprint(resolvedIP, userAgent);
    const normalizedDevice = deviceType ?? 'unknown';
    const now = new Date();
    const preliminaryAudienceTags: string[] = [];

    // Encrypt IP address for storage (GDPR/CCPA compliance)
    const encryptedIP = encryptIP(resolvedIP);

    await withSystemIngestionSession(async tx => {
      let member = await findAudienceMember(
        tx,
        profileId,
        fingerprint,
        audienceMemberId
      );

      if (!member) {
        const [inserted] = await tx
          .insert(audienceMembers)
          .values({
            creatorProfileId: profileId,
            fingerprint: visitorKey(profileId, fingerprint),
            type: 'anonymous',
            displayName: 'Visitor',
            firstSeenAt: now,
            lastSeenAt: now,
            visits: 0,
            engagementScore: 0,
            intentLevel: 'low',
            deviceType: normalizedDevice,
            referrerHistory: [],
            latestActions: [],
            tags: preliminaryAudienceTags,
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
            visits: audienceMembers.visits,
            engagementScore: audienceMembers.engagementScore,
            latestActions: audienceMembers.latestActions,
            geoCity: audienceMembers.geoCity,
            geoCountry: audienceMembers.geoCountry,
            deviceType: audienceMembers.deviceType,
            spotifyConnected: audienceMembers.spotifyConnected,
            tags: audienceMembers.tags,
          });

        if (inserted) {
          member = inserted;
        } else {
          // Another transaction inserted the row first; load the existing record.
          member = await findAudienceMember(tx, profileId, fingerprint);
        }
      }

      if (!member) {
        throw new Error('Unable to resolve audience member');
      }

      const existingActionCount = Array.isArray(member.latestActions)
        ? member.latestActions.length
        : 0;
      const botDetection = detectBot(request, '/api/audience/click', {
        userAgent,
        memberVisits: member.visits ?? 0,
        memberConversions: existingActionCount,
      });
      const audienceTags = botDetection.isBot ? ['bot'] : [];
      const actionCount = Math.min(existingActionCount + 1, 5);
      const weight = getActionWeight(linkType);
      const tags = mergeAudienceTags(member.tags, audienceTags);
      const isBotMember = tags.includes('bot');
      const updatedScore = isBotMember
        ? (member.engagementScore ?? 0)
        : (member.engagementScore ?? 0) + weight;
      const intentLevel = isBotMember
        ? 'low'
        : deriveIntentLevel(member.visits ?? 0, actionCount);

      const metadataWithTipValue =
        linkType === 'tip'
          ? {
              ...metadata,
              tipAmountCents: resolveTipAmountCents(
                metadata as Record<string, unknown> | null
              ),
            }
          : (metadata ?? {});

      await tx.insert(clickEvents).values({
        creatorProfileId: profileId,
        linkId,
        linkType,
        ipAddress: encryptedIP,
        userAgent,
        referrer,
        country,
        city,
        deviceType: normalizedDevice,
        os,
        browser,
        isBot: botDetection.isBot,
        metadata: metadataWithTipValue,
        audienceMemberId: member.id,
      });

      await tx
        .update(audienceMembers)
        .set({
          lastSeenAt: now,
          updatedAt: now,
          engagementScore: updatedScore,
          intentLevel,
          deviceType: normalizedDevice,
          geoCity: city ?? member.geoCity ?? null,
          geoCountry: country ?? member.geoCountry ?? null,
          tags,
          spotifyConnected:
            (member.spotifyConnected ?? false) || linkType === 'listen',
        })
        .where(audienceMemberInProfile(member.id, profileId));

      await recordAudienceEvent(tx, {
        creatorProfileId: profileId,
        audienceMemberId: member.id,
        eventType: resolveAudienceClickEventType(linkType, metadata),
        verb: resolveAudienceClickVerb(linkType),
        confidence: 'observed',
        sourceKind: null,
        sourceLabel: undefined,
        objectType: resolveAudienceClickObjectType(linkType, metadata),
        objectId:
          typeof metadataWithTipValue.contentId === 'string'
            ? metadataWithTipValue.contentId
            : linkId,
        objectLabel:
          actionLabel ??
          (typeof metadataWithTipValue.target === 'string'
            ? metadataWithTipValue.target
            : platform),
        platform,
        properties: metadataWithTipValue,
      });
    });

    return NextResponse.json(
      { success: true, fingerprint },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    logger.error('[Audience Click] Error', error);
    await captureError('Audience click tracking failed', error, {
      route: '/api/audience/click',
      method: 'POST',
    });
    return NextResponse.json(
      { error: 'Unable to record click' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
