import { and, sql as drizzleSql, eq, inArray, lte } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import {
  buildReleaseEmailCanarySendProof,
  isReleaseEmailCanaryRecipient,
  RELEASE_EMAIL_CANARY_MARKER_KEY,
  type ReleaseEmailCanaryScope,
  readReleaseEmailCanaryScope,
} from '@/lib/canaries/release-email';
import { canSendNotification } from '@/lib/creator/segment-registry';
import { explicitSegmentFromSettings } from '@/lib/creator/segments';
import { verifyCronRequest } from '@/lib/cron/auth';
import { db } from '@/lib/db';
import { notificationSubscriptions } from '@/lib/db/schema/analytics';
import { users } from '@/lib/db/schema/auth';
import { discogReleases, providerLinks } from '@/lib/db/schema/content';
import { fanReleaseNotifications } from '@/lib/db/schema/dsp-enrichment';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import type { ReleaseSourceType } from '@/lib/discography/queries';
import { getReleaseDayNotificationEmail } from '@/lib/email/release-day-email';
import { getBatchCreatorEntitlements } from '@/lib/entitlements/creator-plan';
import { env } from '@/lib/env-server';
import { captureError } from '@/lib/error-tracking';
import {
  getReleaseNotificationEligibility,
  type ReleaseNotificationEligibilityReason,
} from '@/lib/notifications/release-eligibility';
import {
  RELEASE_EMAIL_UPGRADE_REASON,
  releaseEmailSendOutcome,
  sendsReleaseEmails,
} from '@/lib/notifications/release-email-cap';
import { sendNotification } from '@/lib/notifications/service';
import { buildReleaseDaySmsBody } from '@/lib/notifications/templates/release-day-sms';
import { resolveCommitSha } from '@/lib/observability/build-info';
import {
  type BlockedEffectReceipt,
  denyAudienceEffect,
} from '@/lib/outbound/audience-effect-policy';
import { toISOStringSafe } from '@/lib/utils/date';
import { logger } from '@/lib/utils/logger';
import type { SenderContext } from '@/types/notifications';
import {
  claimNotification,
  recoverStuckNotifications,
  releaseNotificationIdempotencyKey,
  type StatusWriteGuard,
  UNCLAIMED,
  updateNotificationStatus,
} from './notification-rows';

export const runtime = 'nodejs';
export const maxDuration = 120;

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

// Process up to 200 notifications per run, enough for one frequent-cron slice.
const MAX_NOTIFICATIONS_PER_RUN = 200;

// Timeout for stuck "sending" rows - if a notification has been in "sending" state
// for longer than this, reset it to "pending" for retry. It must stay longer
// than any sender can live (maxDuration here and in /api/cron/frequent).
const SENDING_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes
// ============================================================================
// Types
// ============================================================================

interface PendingNotification {
  id: string;
  creatorProfileId: string;
  releaseId: string;
  campaignId?: string | null; // JOV-2211
  notificationSubscriptionId: string;
  notificationType: string;
  metadata: unknown;
}

type ProcessResult = 'sent' | 'failed' | 'skipped';
type CreatorEntitlementEntry = Parameters<typeof sendsReleaseEmails>[0];
interface ProcessingContext {
  now: Date;
  notification: PendingNotification;
}

async function getCreatorEntitlementsMap(
  creatorProfileIds: string[]
): Promise<Map<string, CreatorEntitlementEntry> | null> {
  try {
    return (await getBatchCreatorEntitlements(creatorProfileIds)) as Map<
      string,
      CreatorEntitlementEntry
    >;
  } catch (error) {
    logger.warn(
      '[send-release-notifications] Batch entitlements lookup failed, preserving pending notifications for retry',
      {
        error: error instanceof Error ? error.message : 'Unknown error',
        creatorCount: creatorProfileIds.length,
      }
    );
    return null;
  }
}

// Type aliases for batch-fetched data to simplify function signatures
type BatchRelease = {
  id: string;
  releaseType: string;
  title: string;
  slug: string;
  artworkUrl: string | null;
  releaseDate: Date | null;
  sourceType: ReleaseSourceType | null;
  canaryMarker: string | null;
};

type BatchCreator = {
  id: string;
  displayName: string | null;
  isClaimed: boolean | null;
  ownerUserId: string | null;
  settings: Record<string, unknown> | null;
  spotifyId: string | null;
  trialNotificationsSent: number | null;
  username: string;
  usernameNormalized: string;
};

type BatchSubscriber = {
  id: string;
  channel: string;
  email: string | null;
  phone: string | null;
  name: string | null;
};

// ============================================================================
// Database Operations
// ============================================================================

async function fetchPendingNotifications(
  now: Date,
  canaryScope: ReleaseEmailCanaryScope | null
): Promise<PendingNotification[]> {
  return db
    .select({
      id: fanReleaseNotifications.id,
      creatorProfileId: fanReleaseNotifications.creatorProfileId,
      releaseId: fanReleaseNotifications.releaseId,
      campaignId: fanReleaseNotifications.campaignId, // JOV-2211
      notificationSubscriptionId:
        fanReleaseNotifications.notificationSubscriptionId,
      notificationType: fanReleaseNotifications.notificationType,
      metadata: fanReleaseNotifications.metadata,
    })
    .from(fanReleaseNotifications)
    .where(
      and(
        eq(fanReleaseNotifications.status, 'pending'),
        inArray(fanReleaseNotifications.notificationType, [
          'release_day',
          'preview',
        ]),
        lte(fanReleaseNotifications.scheduledFor, now),
        canaryScope
          ? eq(
              fanReleaseNotifications.creatorProfileId,
              canaryScope.creatorProfileId
            )
          : undefined
      )
    )
    .orderBy(
      fanReleaseNotifications.scheduledFor,
      fanReleaseNotifications.createdAt
    )
    .limit(MAX_NOTIFICATIONS_PER_RUN);
}

function getCancellationReason(
  reason: ReleaseNotificationEligibilityReason
): string {
  switch (reason) {
    case 'profile_not_claimed':
      return 'Profile must be claimed before notifications can send';
    case 'spotify_required':
      return 'Spotify must be connected before notifications can send';
    case 'catalog_import_pending':
      return 'Catalog import is still pending';
    case 'release_not_spotify_imported':
      return 'Release was not imported from Spotify';
    case 'notifications_disabled':
      return RELEASE_EMAIL_UPGRADE_REASON;
    case 'no_verified_subscribers':
      return 'No verified subscribers remain';
    case 'no_smart_link':
      return 'Release smart link is missing';
    case 'trial_exhausted':
      return 'Trial notification quota exhausted';
    case 'already_notified':
      return 'Release notification already processed';
    default:
      return 'Release notification is not eligible to send';
  }
}

// ============================================================================
// Batch Data Fetching
// ============================================================================

async function batchFetchReleases(releaseIds: string[]) {
  if (releaseIds.length === 0) return new Map();

  const releases = await db
    .select({
      id: discogReleases.id,
      title: discogReleases.title,
      releaseType: discogReleases.releaseType,
      slug: discogReleases.slug,
      artworkUrl: discogReleases.artworkUrl,
      releaseDate: discogReleases.releaseDate,
      sourceType: discogReleases.sourceType,
      canaryMarker: drizzleSql<
        string | null
      >`${discogReleases.metadata}->>${RELEASE_EMAIL_CANARY_MARKER_KEY}`,
    })
    .from(discogReleases)
    .where(inArray(discogReleases.id, releaseIds));

  return new Map(releases.map(r => [r.id, r]));
}

async function batchFetchCreatorProfiles(creatorProfileIds: string[]) {
  if (creatorProfileIds.length === 0) return new Map();

  const creators = await db
    .select({
      id: creatorProfiles.id,
      displayName: creatorProfiles.displayName,
      isClaimed: creatorProfiles.isClaimed,
      ownerUserId: creatorProfiles.userId,
      settings: creatorProfiles.settings,
      spotifyId: creatorProfiles.spotifyId,
      trialNotificationsSent: users.trialNotificationsSent,
      username: creatorProfiles.username,
      usernameNormalized: creatorProfiles.usernameNormalized,
    })
    .from(creatorProfiles)
    .leftJoin(users, eq(users.id, creatorProfiles.userId))
    .where(inArray(creatorProfiles.id, creatorProfileIds));

  return new Map(creators.map(c => [c.id, c]));
}

async function batchFetchSubscribers(subscriptionIds: string[]) {
  if (subscriptionIds.length === 0) return new Map();

  const subscribers = await db
    .select({
      id: notificationSubscriptions.id,
      channel: notificationSubscriptions.channel,
      email: notificationSubscriptions.email,
      phone: notificationSubscriptions.phone,
      name: notificationSubscriptions.name,
    })
    .from(notificationSubscriptions)
    .where(
      and(
        inArray(notificationSubscriptions.id, subscriptionIds),
        drizzleSql`${notificationSubscriptions.unsubscribedAt} IS NULL`,
        drizzleSql`${notificationSubscriptions.confirmedAt} IS NOT NULL`,
        drizzleSql`(${notificationSubscriptions.preferences}->>'releaseDay')::boolean = true`
      )
    );

  return new Map(subscribers.map(s => [s.id, s]));
}

async function batchFetchStreamingLinks(releaseIds: string[]) {
  if (releaseIds.length === 0) return new Map();

  const links = await db
    .select({
      releaseId: providerLinks.releaseId,
      providerId: providerLinks.providerId,
      url: providerLinks.url,
    })
    .from(providerLinks)
    .where(
      and(
        eq(providerLinks.ownerType, 'release'),
        inArray(providerLinks.releaseId, releaseIds)
      )
    );

  // Group links by release ID
  const linksMap = new Map<
    string,
    Array<{ providerId: string; url: string }>
  >();
  for (const link of links) {
    // Skip links with null releaseId
    if (!link.releaseId) continue;

    const releaseLinks = linksMap.get(link.releaseId) ?? [];
    releaseLinks.push({
      providerId: link.providerId,
      url: link.url,
    });
    linksMap.set(link.releaseId, releaseLinks);
  }

  return linksMap;
}

// ============================================================================
// Notification Processing
// ============================================================================

async function sendEmailNotification(
  ctx: ProcessingContext,
  subscriber: { email: string },
  emailData: {
    subject: string;
    text: string;
    html: string;
    headers?: Record<string, string>;
    deliveryMetadata?: Record<string, string>;
  },
  senderContext: SenderContext
): Promise<ProcessResult> {
  const result = await sendNotification(
    {
      id: ctx.notification.id,
      subject: emailData.subject,
      text: emailData.text,
      html: emailData.html,
      headers: emailData.headers,
      ...(emailData.deliveryMetadata && {
        deliveryMetadata: emailData.deliveryMetadata,
      }),
      idempotencyKey: releaseNotificationIdempotencyKey(ctx.notification.id),
      channels: ['email'],
      category: 'marketing',
      emailRoute: {
        stream: 'fan-alerts',
        purpose: 'release-day',
        consent: 'opt-in',
      },
      senderContext,
    },
    { email: subscriber.email }
  );

  // A send refused at the monthly cap is cancelled, not failed (overage counted).
  if (
    result.skipped.some(item =>
      /^(stream-paused|rate-limited|provider-not-configured):/.test(
        item.detail ?? ''
      )
    )
  ) {
    await updateNotificationStatus(
      ctx.notification.id,
      ctx.now,
      'pending',
      'Fan alerts held',
      { holder: 'claim', claimedAt: ctx.now }
    );
    return 'skipped';
  }
  const outcome = releaseEmailSendOutcome(result);
  await updateNotificationStatus(
    ctx.notification.id,
    ctx.now,
    outcome.status,
    outcome.error,
    { holder: 'claim', claimedAt: ctx.now }
  );
  return outcome.result;
}

async function sendSmsNotification(
  ctx: ProcessingContext,
  subscriber: { phone: string },
  smsInputs: {
    artistName: string;
    releaseTitle: string;
    username: string;
    slug: string;
  },
  senderContext: SenderContext
): Promise<ProcessResult> {
  const body = buildReleaseDaySmsBody(smsInputs);

  const result = await sendNotification(
    {
      id: ctx.notification.id,
      // SMS has no separate subject; reuse text so the dispatch contract holds.
      subject: body,
      text: body,
      channels: ['sms'],
      category: 'marketing',
      senderContext,
    },
    { phone: subscriber.phone }
  );

  const success = result.delivered?.length > 0;

  let status: 'sent' | 'failed' | 'cancelled';
  let error: string | null;

  if (success) {
    status = 'sent';
    error = null;
  } else if ((result.skipped?.length ?? 0) > 0) {
    // Suppressed/stopped SMS — don't bill or alarm, just mark cancelled
    status = 'cancelled';
    error = null;
  } else {
    status = 'failed';
    error = result.errors?.[0]?.error ?? 'Unknown error';
  }

  await updateNotificationStatus(ctx.notification.id, ctx.now, status, error, {
    holder: 'claim',
    claimedAt: ctx.now,
  });

  return (
    success ? 'sent' : (result.skipped?.length ?? 0) > 0 ? 'skipped' : 'failed'
  ) as ProcessResult;
}

async function processNotificationWithBatchedData(ctx: {
  /** Set only when audience delivery is denied: limits dispatch to the canary. */
  canaryScope: ReleaseEmailCanaryScope | null;
  notification: PendingNotification;
  now: Date;
  releasesMap: Map<string, BatchRelease>;
  creatorsMap: Map<string, BatchCreator>;
  subscribersMap: Map<string, BatchSubscriber>;
  linksMap: Map<string, Array<{ providerId: string; url: string }>>;
  entitlementsMap: NonNullable<
    Awaited<ReturnType<typeof getCreatorEntitlementsMap>>
  >;
  creatorTrialCounts: Map<
    string,
    {
      isTrialing: boolean;
      trialNotificationsSent: number;
    }
  >;
}): Promise<ProcessResult> {
  const {
    canaryScope,
    notification,
    now,
    releasesMap,
    creatorsMap,
    subscribersMap,
    linksMap,
    entitlementsMap,
    creatorTrialCounts,
  } = ctx;
  let guard: StatusWriteGuard = UNCLAIMED;
  try {
    const release = releasesMap.get(notification.releaseId);
    if (!release) {
      throw new Error(`Release not found: ${notification.releaseId}`);
    }

    if (release.releaseDate && release.releaseDate > now) {
      await updateNotificationStatus(
        notification.id,
        now,
        'cancelled',
        'Release date changed to future date',
        UNCLAIMED
      );
      logger.info(
        `[send-release-notifications] Cancelled notification ${notification.id} - release date changed to ${toISOStringSafe(release.releaseDate)}`
      );
      return 'skipped';
    }

    const creator = creatorsMap.get(notification.creatorProfileId);
    if (!creator) {
      throw new Error(`Creator not found: ${notification.creatorProfileId}`);
    }

    const subscriber = subscribersMap.get(
      notification.notificationSubscriptionId
    );
    if (
      canaryScope &&
      !isReleaseEmailCanaryRecipient(canaryScope, {
        creatorProfileId: notification.creatorProfileId,
        channel: subscriber?.channel,
        email: subscriber?.email,
      })
    ) {
      // Leave a non-canary row untouched while audience delivery is denied.
      return 'skipped';
    }
    const links = linksMap.get(release.id) ?? [];
    const creatorEntitlements = entitlementsMap.get(
      notification.creatorProfileId
    );

    if (!creatorEntitlements) {
      throw new Error(
        `Creator entitlements missing: ${notification.creatorProfileId}`
      );
    }

    const spotifyImportStatus =
      typeof creator.settings?.spotifyImportStatus === 'string'
        ? creator.settings.spotifyImportStatus
        : null;
    const trialState = creatorTrialCounts.get(
      notification.creatorProfileId
    ) ?? {
      isTrialing: creatorEntitlements.plan === 'trial',
      trialNotificationsSent: creator.trialNotificationsSent ?? 0,
    };
    creatorTrialCounts.set(notification.creatorProfileId, trialState);

    const eligibility = getReleaseNotificationEligibility({
      canSendNotifications: sendsReleaseEmails(creatorEntitlements),
      hasSmartLink: links.length > 0,
      isClaimed: creator.isClaimed === true,
      isTrialing: trialState.isTrialing,
      releaseSourceType: release.sourceType,
      spotifyId: creator.spotifyId,
      spotifyImportStatus,
      trialNotificationsSent: trialState.trialNotificationsSent,
      verifiedSubscriberCount: subscriber ? 1 : 0,
    });

    if (!eligibility.eligible) {
      await updateNotificationStatus(
        notification.id,
        now,
        'cancelled',
        getCancellationReason(eligibility.reason),
        UNCLAIMED
      );
      return 'skipped';
    }

    // Segment gate (JOV-9679): release-day messages are music-segment
    // templates. Only an explicit non-music segment blocks; unlabeled
    // profiles with release records keep sending.
    const explicitSegment = explicitSegmentFromSettings(creator.settings);
    if (
      explicitSegment &&
      !canSendNotification('release_day_sms', explicitSegment)
    ) {
      await updateNotificationStatus(
        notification.id,
        now,
        'cancelled',
        'Release notifications do not apply to this creator segment',
        UNCLAIMED
      );
      return 'skipped';
    }

    const claimed = await claimNotification(notification.id, now);
    if (!claimed) {
      return 'skipped';
    }
    // claimNotification wrote updatedAt = now: that is this sender's claim.
    guard = { holder: 'claim', claimedAt: now };

    if (!subscriber) {
      await updateNotificationStatus(
        notification.id,
        now,
        'cancelled',
        'No verified subscribers remain',
        guard
      );
      return 'skipped';
    }

    const artistName = creator.displayName ?? creator.username;
    const senderContext: SenderContext = {
      creatorProfileId: creator.id,
      displayName: artistName,
      emailType: 'release_notification',
      referenceId: release.id,
    };

    if (subscriber.channel === 'email' && subscriber.email) {
      const emailData = getReleaseDayNotificationEmail({
        artistName,
        releaseTitle: release.title,
        releaseType: release.releaseType,
        artworkUrl: release.artworkUrl,
        username: creator.usernameNormalized,
        slug: release.slug,
        subscriberId: subscriber.id,
        email: subscriber.email,
      });
      const canaryProof = buildReleaseEmailCanarySendProof(
        readReleaseEmailCanaryScope(env),
        {
          creatorProfileId: creator.id,
          channel: subscriber.channel,
          email: subscriber.email,
        },
        release.canaryMarker,
        resolveCommitSha()
      );
      const result = await sendEmailNotification(
        { now, notification },
        { email: subscriber.email },
        canaryProof
          ? {
              ...emailData,
              headers: { ...emailData.headers, ...canaryProof.headers },
              deliveryMetadata: canaryProof.deliveryMetadata,
            }
          : emailData,
        senderContext
      );

      // The shared sender atomically reserves trial email usage before delivery.
      if (result === 'sent' && trialState.isTrialing) {
        trialState.trialNotificationsSent += 1;
      }

      return result;
    }

    if (subscriber.channel === 'sms' && subscriber.phone) {
      const result = await sendSmsNotification(
        { now, notification },
        { phone: subscriber.phone },
        {
          artistName,
          releaseTitle: release.title,
          username: creator.usernameNormalized,
          slug: release.slug,
        },
        senderContext
      );

      return result;
    }

    await updateNotificationStatus(
      notification.id,
      now,
      'failed',
      'No valid contact information',
      guard
    );
    return 'failed';
  } catch (error) {
    await updateNotificationStatus(
      notification.id,
      now,
      'failed',
      error instanceof Error ? error.message : 'Unknown error',
      guard
    );
    logger.error(
      '[send-release-notifications] Failed to send notification:',
      error
    );
    return 'failed';
  }
}

// ============================================================================
// API Route Handler
// ============================================================================

function createEmptyResponse(now: Date): NextResponse {
  return NextResponse.json(
    {
      success: true,
      message: 'No pending notifications to send',
      sent: 0,
      failed: 0,
      skipped: 0,
      processed: 0,
      timestamp: now.toISOString(),
    },
    { headers: NO_STORE_HEADERS }
  );
}

function createSuccessResponse(
  totalSent: number,
  totalFailed: number,
  totalSkipped: number,
  processed: number,
  now: Date
): NextResponse {
  return NextResponse.json(
    {
      success: true,
      message: `Sent ${totalSent}, skipped ${totalSkipped}, failed ${totalFailed}`,
      sent: totalSent,
      failed: totalFailed,
      skipped: totalSkipped,
      processed,
      timestamp: now.toISOString(),
    },
    { headers: NO_STORE_HEADERS }
  );
}

function createErrorResponse(error: unknown): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error: error instanceof Error ? error.message : 'Processing failed',
    },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}

/**
 * Process notifications in parallel batches and return totals.
 */
async function processNotificationBatches(
  pendingNotifications: PendingNotification[],
  now: Date,
  releasesMap: Map<string, BatchRelease>,
  creatorsMap: Map<string, BatchCreator>,
  subscribersMap: Map<string, BatchSubscriber>,
  linksMap: Map<string, Array<{ providerId: string; url: string }>>,
  entitlementsMap: NonNullable<
    Awaited<ReturnType<typeof getCreatorEntitlementsMap>>
  >,
  canaryScope: ReleaseEmailCanaryScope | null
): Promise<{ totalSent: number; totalFailed: number; totalSkipped: number }> {
  let totalSent = 0;
  let totalFailed = 0;
  let totalSkipped = 0;
  const creatorTrialCounts = new Map<
    string,
    {
      isTrialing: boolean;
      trialNotificationsSent: number;
    }
  >();

  for (const notification of pendingNotifications) {
    const result = await processNotificationWithBatchedData({
      canaryScope,
      notification,
      now,
      releasesMap,
      creatorsMap,
      subscribersMap,
      linksMap,
      entitlementsMap,
      creatorTrialCounts,
    });

    if (result === 'sent') {
      totalSent += 1;
      continue;
    }

    if (result === 'failed') {
      totalFailed += 1;
      continue;
    }

    totalSkipped += 1;
  }

  return { totalSent, totalFailed, totalSkipped };
}

/**
 * Core logic for sending pending release notifications.
 * Exported for use by the consolidated /api/cron/frequent handler.
 */
export async function sendPendingNotifications(): Promise<{
  sent: number;
  failed: number;
  skipped: number;
  processed: number;
  policyBlocked?: BlockedEffectReceipt;
  canaryOnly?: true;
}> {
  const policy = denyAudienceEffect('audience.bulk.send');
  let canaryScope: ReleaseEmailCanaryScope | null = null;
  if (!policy.dispatchAllowed) {
    // Refuse stored jobs, recovery and retries before reading recipients or
    // mutating queue rows. Consent and entitlements cannot grant dispatch.
    // JOV-9779: one synthetic profile and inbox, or the original refusal.
    canaryScope = readReleaseEmailCanaryScope(env);
    if (!canaryScope) {
      return {
        sent: 0,
        failed: 0,
        skipped: 0,
        processed: 0,
        policyBlocked: policy,
      };
    }
  }
  const canaryResult = canaryScope
    ? ({ policyBlocked: policy, canaryOnly: true } as const)
    : {};
  const now = new Date();
  const sendingTimeoutThreshold = new Date(now.getTime() - SENDING_TIMEOUT_MS);

  // Recovery: Reset stuck "sending" rows back to "pending" for retry
  const recoveredCount = await recoverStuckNotifications(
    now,
    sendingTimeoutThreshold,
    canaryScope
  );
  if (recoveredCount > 0) {
    logger.info(
      `[send-release-notifications] Recovered ${recoveredCount} stuck "sending" rows`
    );
  }

  // Find pending notifications that are due
  const pendingNotifications = await fetchPendingNotifications(
    now,
    canaryScope
  );

  if (pendingNotifications.length === 0) {
    logger.info('[send-release-notifications] No pending notifications');
    return { sent: 0, failed: 0, skipped: 0, processed: 0, ...canaryResult };
  }

  // Batch fetch all required data upfront
  const releaseIds = [...new Set(pendingNotifications.map(n => n.releaseId))];
  const creatorProfileIds = [
    ...new Set(pendingNotifications.map(n => n.creatorProfileId)),
  ];
  const subscriptionIds = [
    ...new Set(pendingNotifications.map(n => n.notificationSubscriptionId)),
  ];

  const [releasesMap, creatorsMap, subscribersMap, linksMap] =
    await Promise.all([
      batchFetchReleases(releaseIds),
      batchFetchCreatorProfiles(creatorProfileIds),
      batchFetchSubscribers(subscriptionIds),
      batchFetchStreamingLinks(releaseIds),
    ]);

  const entitlementsMap = await getCreatorEntitlementsMap(creatorProfileIds);
  if (!entitlementsMap) {
    throw new Error(
      'Creator entitlements lookup failed while sending release notifications'
    );
  }

  const eligibleCreatorIds = new Set(
    [...entitlementsMap.entries()]
      .filter(([, value]) => sendsReleaseEmails(value))
      .map(([profileId]) => profileId)
  );

  // Cancel notifications for ineligible creators
  const ineligibleNotifications = pendingNotifications.filter(
    n => !eligibleCreatorIds.has(n.creatorProfileId)
  );
  if (ineligibleNotifications.length > 0) {
    const now2 = new Date();
    await Promise.all(
      ineligibleNotifications.map(n =>
        updateNotificationStatus(
          n.id,
          now2,
          'cancelled',
          RELEASE_EMAIL_UPGRADE_REASON,
          UNCLAIMED
        )
      )
    );
    logger.info(
      `[send-release-notifications] Cancelled ${ineligibleNotifications.length} notifications for free-plan creators`
    );
  }

  // Filter to only eligible notifications
  const eligibleNotifications = pendingNotifications.filter(n =>
    eligibleCreatorIds.has(n.creatorProfileId)
  );

  if (eligibleNotifications.length === 0) {
    return {
      sent: 0,
      failed: 0,
      skipped: ineligibleNotifications.length,
      processed: pendingNotifications.length,
      ...canaryResult,
    };
  }

  // Process notifications in parallel batches
  const totals = await processNotificationBatches(
    eligibleNotifications,
    now,
    releasesMap,
    creatorsMap,
    subscribersMap,
    linksMap,
    entitlementsMap,
    canaryScope
  );

  logger.info(
    `[send-release-notifications] Sent ${totals.totalSent}, skipped ${totals.totalSkipped + ineligibleNotifications.length}, failed ${totals.totalFailed}`
  );

  return {
    sent: totals.totalSent,
    failed: totals.totalFailed,
    skipped: totals.totalSkipped + ineligibleNotifications.length,
    processed: pendingNotifications.length,
    ...canaryResult,
  };
}

/**
 * Cron job to send pending release day notifications.
 *
 * Schedule: Every 15 minutes via /api/cron/frequent
 */
export async function GET(request: Request) {
  const authError = verifyCronRequest(request, {
    route: '/api/cron/send-release-notifications',
  });
  if (authError) return authError;

  try {
    const result = await sendPendingNotifications();

    if (result.policyBlocked && !result.canaryOnly) {
      return NextResponse.json(
        {
          success: true,
          message:
            'Audience delivery is disabled; no release notifications were attempted',
          ...result,
          timestamp: new Date().toISOString(),
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    if (result.processed === 0) {
      return createEmptyResponse(new Date());
    }

    return createSuccessResponse(
      result.sent,
      result.failed,
      result.skipped,
      result.processed,
      new Date()
    );
  } catch (error) {
    logger.error('[send-release-notifications] Processing failed:', error);
    await captureError('Release notification sending cron failed', error, {
      route: '/api/cron/send-release-notifications',
      method: 'GET',
    });
    return createErrorResponse(error);
  }
}
