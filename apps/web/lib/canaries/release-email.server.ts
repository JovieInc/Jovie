import 'server-only';
import { randomBytes } from 'node:crypto';
import { and, desc, sql as drizzleSql, eq, gte, inArray } from 'drizzle-orm';
import { BASE_URL } from '@/constants/domains';
import {
  buildReleaseEmailCanaryRefusal,
  buildReleaseEmailCanaryReleaseTitle,
  buildReleaseEmailCanaryRunId,
  evaluateReleaseEmailCanary,
  isReleaseEmailCanaryArtistEmail,
  isReleaseEmailCanaryProven,
  RELEASE_EMAIL_CANARY_BUILD_KEY,
  RELEASE_EMAIL_CANARY_MARKER_KEY,
  RELEASE_EMAIL_CANARY_METADATA_KEY,
  RELEASE_EMAIL_CANARY_PENDING_REDIS_KEY,
  RELEASE_EMAIL_CANARY_REDIS_KEY,
  type ReleaseEmailCanaryPendingRun,
  type ReleaseEmailCanaryReceipt,
  type ReleaseEmailCanaryScope,
  readReleaseEmailCanaryScope,
  releaseEmailCanaryPendingRunSchema,
  releaseEmailCanaryReceiptSchema,
} from '@/lib/canaries/release-email';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { fanReleaseNotifications } from '@/lib/db/schema/dsp-enrichment';
import { inboundEmails } from '@/lib/db/schema/inbox';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { notificationDeliveryLog } from '@/lib/db/schema/suppression';
import { upsertProviderLink, upsertRelease } from '@/lib/discography/queries';
import { env } from '@/lib/env-server';
import { captureError } from '@/lib/error-tracking';
import { hashEmail } from '@/lib/notifications/suppression';
import { resolveCommitSha } from '@/lib/observability/build-info';
import { getRedis } from '@/lib/redis';
import { logger } from '@/lib/utils/logger';

const RECEIPT_TTL_SECONDS = 26 * 60 * 60;
function deployedSha(): string | null {
  return resolveCommitSha() ?? null;
}
async function readPendingRun(): Promise<ReleaseEmailCanaryPendingRun | null> {
  const redis = getRedis();
  if (!redis) return null;
  const raw = await redis.get<unknown>(RELEASE_EMAIL_CANARY_PENDING_REDIS_KEY);
  const parsed = releaseEmailCanaryPendingRunSchema.safeParse(
    typeof raw === 'string' ? JSON.parse(raw) : raw
  );
  return parsed.success ? parsed.data : null;
}
async function verifyCanaryProfile(
  scope: ReleaseEmailCanaryScope
): Promise<{ username: string } | null> {
  const [row] = await db
    .select({
      username: creatorProfiles.usernameNormalized,
      isClaimed: creatorProfiles.isClaimed,
      ownerEmail: users.email,
    })
    .from(creatorProfiles)
    .leftJoin(users, eq(users.id, creatorProfiles.userId))
    .where(eq(creatorProfiles.id, scope.creatorProfileId))
    .limit(1);
  if (
    !row?.username ||
    row.isClaimed !== true ||
    !isReleaseEmailCanaryArtistEmail(row.ownerEmail)
  ) {
    return null;
  }
  return { username: row.username };
}
async function observePendingRun(
  scope: ReleaseEmailCanaryScope,
  pending: ReleaseEmailCanaryPendingRun
) {
  const [notification] = await db
    .select({
      id: fanReleaseNotifications.id,
      status: fanReleaseNotifications.status,
      createdAt: fanReleaseNotifications.createdAt,
      sentAt: fanReleaseNotifications.sentAt,
    })
    .from(fanReleaseNotifications)
    .where(
      and(
        eq(fanReleaseNotifications.releaseId, pending.releaseId),
        eq(fanReleaseNotifications.creatorProfileId, scope.creatorProfileId)
      )
    )
    .orderBy(desc(fanReleaseNotifications.createdAt))
    .limit(1);
  const log = await db
    .select({
      status: notificationDeliveryLog.status,
      providerMessageId: notificationDeliveryLog.providerMessageId,
      createdAt: notificationDeliveryLog.createdAt,
      notificationId: drizzleSql<
        string | null
      >`${notificationDeliveryLog.metadata}->>'notificationId'`,
      // Set on opens and clicks, which are logged as delivered but prove less.
      eventType: drizzleSql<
        string | null
      >`${notificationDeliveryLog.metadata}->>'eventType'`,
      marker: drizzleSql<
        string | null
      >`${notificationDeliveryLog.metadata}->>${RELEASE_EMAIL_CANARY_MARKER_KEY}`,
      buildSha: drizzleSql<
        string | null
      >`${notificationDeliveryLog.metadata}->>${RELEASE_EMAIL_CANARY_BUILD_KEY}`,
    })
    .from(notificationDeliveryLog)
    .where(
      and(
        eq(
          notificationDeliveryLog.recipientHash,
          hashEmail(scope.recipientEmail)
        ),
        inArray(notificationDeliveryLog.status, [
          'sent',
          'delivered',
          'bounced',
          'complained',
        ]),
        gte(
          notificationDeliveryLog.createdAt,
          new Date(pending.releaseCreatedAt)
        )
      )
    );
  const sends = log
    .filter(
      row =>
        row.status === 'sent' &&
        (row.marker === pending.marker ||
          (!!notification && row.notificationId === notification.id))
    )
    .map(row => ({
      providerMessageId: row.providerMessageId,
      marker: row.marker,
      buildSha: row.buildSha,
      acceptedAt: row.createdAt,
    }));
  const providerReports = env.RESEND_WEBHOOK_SECRET
    ? log.flatMap(({ status, eventType, providerMessageId, createdAt }) =>
        status === 'bounced' ||
        status === 'complained' ||
        (status === 'delivered' && !eventType)
          ? [{ status, providerMessageId, reportedAt: createdAt }]
          : []
      )
    : null;
  const inboxMessages = env.RESEND_INBOUND_WEBHOOK_SECRET
    ? (
        await db
          .select({
            receivedAt: inboundEmails.createdAt,
            headers: inboundEmails.rawHeaders,
            bodyHtml: inboundEmails.bodyHtml,
          })
          .from(inboundEmails)
          .where(
            and(
              eq(inboundEmails.creatorProfileId, scope.creatorProfileId),
              drizzleSql`lower(${inboundEmails.toEmail}) = ${scope.recipientEmail}`,
              gte(inboundEmails.createdAt, new Date(pending.releaseCreatedAt))
            )
          )
      ).map(row => ({ ...row }))
    : null;
  return {
    notification: notification ?? null,
    sends,
    providerReports,
    inboxMessages,
  };
}
async function triggerCanaryRelease(
  scope: ReleaseEmailCanaryScope,
  username: string,
  now: Date
): Promise<ReleaseEmailCanaryPendingRun> {
  const runId = buildReleaseEmailCanaryRunId(now);
  const title = buildReleaseEmailCanaryReleaseTitle(runId);
  const marker = randomBytes(16).toString('hex');
  const release = await upsertRelease({
    creatorProfileId: scope.creatorProfileId,
    title,
    slug: runId,
    releaseType: 'single',
    releaseDate: now,
    totalTracks: 1,
    sourceType: 'ingested',
    metadata: {
      [RELEASE_EMAIL_CANARY_METADATA_KEY]: runId,
      [RELEASE_EMAIL_CANARY_MARKER_KEY]: marker,
    },
  });
  await upsertProviderLink({
    releaseId: release.id,
    providerId: 'spotify',
    url: `${BASE_URL}/${encodeURIComponent(username)}/${encodeURIComponent(runId)}`,
    sourceType: 'ingested',
    isPrimary: true,
    metadata: { [RELEASE_EMAIL_CANARY_METADATA_KEY]: runId },
  });
  return releaseEmailCanaryPendingRunSchema.parse({
    schemaVersion: 2,
    runId,
    marker,
    releaseId: release.id,
    releaseTitle: title,
    releaseCreatedAt: (release.createdAt ?? now).toISOString(),
    smartLinkUrl: `${BASE_URL}/${encodeURIComponent(username)}/${encodeURIComponent(release.slug)}`,
    deployedSha: deployedSha(),
  });
}
async function persist(
  receipt: ReleaseEmailCanaryReceipt,
  nextPending: ReleaseEmailCanaryPendingRun | null
): Promise<void> {
  const redis = getRedis();
  if (!redis) {
    logger.warn('[canary/release-email] Redis unavailable; receipt not stored');
    return;
  }
  await redis.set(RELEASE_EMAIL_CANARY_REDIS_KEY, JSON.stringify(receipt), {
    ex: RECEIPT_TTL_SECONDS,
  });
  if (nextPending) {
    await redis.set(
      RELEASE_EMAIL_CANARY_PENDING_REDIS_KEY,
      JSON.stringify(nextPending),
      { ex: RECEIPT_TTL_SECONDS }
    );
  }
}
async function evaluateAndTrigger(
  now: Date
): Promise<ReleaseEmailCanaryReceipt> {
  const scope = readReleaseEmailCanaryScope(env);
  if (!scope) {
    const receipt = buildReleaseEmailCanaryRefusal(
      now,
      deployedSha(),
      'not_configured'
    );
    await persist(receipt, null);
    return receipt;
  }
  const profile = await verifyCanaryProfile(scope);
  if (!profile) {
    const receipt = buildReleaseEmailCanaryRefusal(
      now,
      deployedSha(),
      'canary_profile_invalid'
    );
    await persist(receipt, null);
    await captureError(
      'Release-email canary profile is not the synthetic canary artist',
      new Error('canary_profile_invalid'),
      { route: 'canary/release-email' }
    );
    return receipt;
  }
  const pending = await readPendingRun();
  const observed = pending
    ? await observePendingRun(scope, pending)
    : {
        notification: null,
        sends: [],
        providerReports: null,
        inboxMessages: null,
      };
  const next = await triggerCanaryRelease(scope, profile.username, now);
  const receipt = evaluateReleaseEmailCanary({
    runAt: now,
    deployedSha: deployedSha(),
    pending,
    ...observed,
    nextRunId: next.runId,
  });
  await persist(receipt, next);
  if (
    receipt.status === 'failed' &&
    receipt.failureReason !== 'no_pending_run'
  ) {
    logger.warn('[canary/release-email] Canary failed', {
      failureReason: receipt.failureReason,
      evaluatedRunId: receipt.evaluatedRunId,
    });
  }
  return receipt;
}
export async function runReleaseEmailCanary(
  now: Date = new Date()
): Promise<ReleaseEmailCanaryReceipt & { readonly proven: boolean }> {
  try {
    const receipt = await evaluateAndTrigger(now);
    return {
      ...receipt,
      proven: isReleaseEmailCanaryProven(receipt, now, deployedSha()),
    };
  } catch (error) {
    // Replace any earlier pass, so a crashed run cannot leave it standing.
    await persist(
      buildReleaseEmailCanaryRefusal(now, deployedSha(), 'run_failed'),
      null
    ).catch(() => undefined);
    // Query errors carry their parameters, which include the inbox address.
    throw new Error(
      `Release-email canary run failed (${error instanceof Error ? error.name : 'unknown'})`
    );
  }
}
export async function getReleaseEmailCanaryStatus(): Promise<ReleaseEmailCanaryReceipt | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    const raw = await redis.get<unknown>(RELEASE_EMAIL_CANARY_REDIS_KEY);
    if (!raw) return null;
    const parsed = releaseEmailCanaryReceiptSchema.safeParse(
      typeof raw === 'string' ? JSON.parse(raw) : raw
    );
    return parsed.success ? parsed.data : null;
  } catch (error) {
    logger.warn('[canary/release-email] Failed to read receipt', error);
    return null;
  }
}
