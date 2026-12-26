/**
 * Analytics Data Retention Cleanup
 *
 * Automatically deletes analytics data older than the configured retention period.
 * Default: 90 days (1 year for chat data)
 * Configurable via ANALYTICS_RETENTION_DAYS environment variable.
 *
 * Uses batched deletes to avoid locking tables or timing out the cron window.
 * The cron will chip away at large backlogs over multiple Sunday runs.
 *
 * Compliance: GDPR Article 5(1)(e), CCPA data minimization
 */

import * as Sentry from '@sentry/nextjs';
import {
  and,
  sql as drizzleSql,
  eq,
  inArray,
  isNotNull,
  lt,
  type SQL,
} from 'drizzle-orm';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { db } from '@/lib/db';
import { unwrapPgError } from '@/lib/db/errors';
import { adminAuditLog } from '@/lib/db/schema/admin';
import {
  audienceMembers,
  clickEvents,
  notificationSubscriptions,
  serverAnalyticsEvents,
} from '@/lib/db/schema/analytics';
import { billingAuditLog, stripeWebhookEvents } from '@/lib/db/schema/billing';
import { chatAuditLog, chatMessages } from '@/lib/db/schema/chat';
import { emailEngagement } from '@/lib/db/schema/email-engagement';
import { ingestionJobs } from '@/lib/db/schema/ingestion';
import { pixelEvents } from '@/lib/db/schema/pixels';
import { emailSendAttribution } from '@/lib/db/schema/sender';
import {
  emailSuppressions,
  notificationDeliveryLog,
  unsubscribeTokens,
  webhookEvents,
} from '@/lib/db/schema/suppression';
import { sqlTimestamp } from '@/lib/db/sql-helpers';
import { env } from '@/lib/env-server';

// Default retention period in days
const DEFAULT_RETENTION_DAYS = 90;
const CHAT_RETENTION_DAYS = 365;
const BATCH_SIZE = 1000;
const DEADLOCK_RETRY_DELAY_MS = 25;

// Get configured retention period
export function getRetentionDays(): number {
  const envValue = env.ANALYTICS_RETENTION_DAYS;
  if (envValue) {
    const parsed = Number.parseInt(envValue, 10);
    if (!Number.isNaN(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return DEFAULT_RETENTION_DAYS;
}

// Calculate the cutoff date for data retention
export function getRetentionCutoffDate(retentionDays?: number): Date {
  const days = retentionDays ?? getRetentionDays();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  cutoff.setHours(0, 0, 0, 0); // Start of day
  return cutoff;
}

export interface RetentionCleanupResult {
  // Original tables
  clickEventsDeleted: number;
  audienceMembersDeleted: number;
  notificationSubscriptionsDeleted: number;
  serverAnalyticsEventsDeleted: number;
  // New tables - 90 day retention
  pixelEventsDeleted: number;
  stripeWebhookEventsDeleted: number;
  webhookEventsDeleted: number;
  notificationDeliveryLogDeleted: number;
  emailEngagementDeleted: number;
  billingAuditLogDeleted: number;
  adminAuditLogDeleted: number;
  ingestionJobsDeleted: number;
  // New tables - 1 year retention
  chatMessagesDeleted: number;
  chatAuditLogDeleted: number;
  // Expired tokens/attributions
  unsubscribeTokensDeleted: number;
  emailSendAttributionDeleted: number;
  emailSuppressionsDeleted: number;
  // Metadata
  cutoffDate: Date;
  chatCutoffDate: Date;
  retentionDays: number;
  duration: number;
}

async function executeDeleteBatch(statement: SQL) {
  try {
    return await db.execute(statement);
  } catch (error) {
    // A deadlock aborts this standalone statement. Replay it once, not the
    // cleanup or any preceding committed batch. Other outcomes are not replayed.
    if (unwrapPgError(error).code !== '40P01') throw error;
    await new Promise<void>(resolve =>
      setTimeout(resolve, DEADLOCK_RETRY_DELAY_MS)
    );
    return db.execute(statement);
  }
}

/**
 * Batch delete rows matching a condition to avoid table locks and timeouts.
 * Uses ctid-based subquery to delete in chunks without needing column references.
 */
async function batchDelete(
  table: PgTable,
  condition: SQL,
  batchSize = BATCH_SIZE
): Promise<number> {
  const { name: tableName } = getTableConfig(table);
  const tableRef = drizzleSql.identifier(tableName);
  let totalDeleted = 0;
  let deleted: number;
  do {
    const result = await executeDeleteBatch(
      drizzleSql`DELETE FROM ${tableRef}
        WHERE ctid IN (
          SELECT ctid FROM ${tableRef}
          WHERE ${condition}
          LIMIT ${batchSize}
        )`
    );
    deleted = Number(result.rowCount ?? 0);
    totalDeleted += deleted;
  } while (deleted === batchSize);
  return totalDeleted;
}

/**
 * Count rows matching a condition (for dry-run mode).
 */
async function countRows(table: PgTable, condition: SQL): Promise<number> {
  const result = await db
    .select({ count: drizzleSql<number>`COUNT(*)` })
    .from(table)
    .where(condition);
  return Number(result[0]?.count ?? 0);
}

// --- Cleanup functions for each table ---

async function cleanupClickEvents(
  cutoffDate: Date,
  dryRun: boolean
): Promise<number> {
  const condition = lt(clickEvents.createdAt, cutoffDate);
  return dryRun
    ? countRows(clickEvents, condition)
    : batchDelete(clickEvents, condition);
}

async function cleanupAudienceMembers(
  cutoffDate: Date,
  dryRun: boolean
): Promise<number> {
  const condition = drizzleSql`${audienceMembers.lastSeenAt} < ${sqlTimestamp(cutoffDate)}
    AND ${audienceMembers.type} = 'anonymous'
    AND ${audienceMembers.email} IS NULL
    AND ${audienceMembers.phone} IS NULL`;
  return dryRun
    ? countRows(audienceMembers, condition)
    : batchDelete(audienceMembers, condition);
}

async function cleanupNotificationSubscriptions(
  cutoffDate: Date,
  dryRun: boolean
): Promise<number> {
  const sub = notificationSubscriptions;
  const staleActivity = drizzleSql`GREATEST(
    ${sub.confirmationSentAt}, ${sub.emailOtpLastSentAt}, ${sub.emailOtpExpiresAt},
    ${sub.unsubscribedAt}, ${sub.artistEmailOptOutAt}
  ) < ${sqlTimestamp(cutoffDate)}`;
  const staleRevocation = drizzleSql`${sub.unsubscribedAt} IS NOT NULL
    AND (${sub.confirmedAt} IS NULL OR ${sub.confirmedAt} < ${sub.unsubscribedAt})`;
  const unansweredChallenge = drizzleSql`${sub.unsubscribedAt} IS NULL
    AND ${sub.confirmedAt} IS NULL AND ${sub.channel} = 'email'
    AND (
      (${sub.confirmationToken} IS NOT NULL AND ${sub.confirmationSentAt} IS NOT NULL)
      OR (${sub.emailOtpHash} IS NOT NULL AND ${sub.emailOtpLastSentAt} IS NOT NULL
        AND ${sub.emailOtpExpiresAt} IS NOT NULL)
    )`;
  const preservesExportRevocations = drizzleSql`(
    (${sub.unsubscribedAt} IS NULL AND ${sub.artistEmailOptOutAt} IS NULL)
    OR NOT EXISTS (
      SELECT 1 FROM ${sub} AS sibling
      WHERE sibling.creator_profile_id = ${sub.creatorProfileId}
        AND sibling.id <> ${sub.id}
        AND sibling.channel = 'email'
        AND lower(trim(sibling.email)) = lower(trim(${sub.email}))
    )
  )`;
  const condition = drizzleSql`${lt(sub.createdAt, cutoffDate)}
    AND ${staleActivity}
    AND ${sub.smsConsentAt} IS NULL
    AND (${sub.artistEmailOptInAt} IS NULL OR ${sub.artistEmailOptInAt} <= ${sub.artistEmailOptOutAt})
    AND ((${staleRevocation}) OR (${unansweredChallenge}))
    AND ${preservesExportRevocations}`;
  return dryRun
    ? countRows(notificationSubscriptions, condition)
    : batchDelete(notificationSubscriptions, condition);
}

async function cleanupServerAnalyticsEvents(
  cutoffDate: Date,
  dryRun: boolean
): Promise<number> {
  const condition = lt(serverAnalyticsEvents.createdAt, cutoffDate);
  return dryRun
    ? countRows(serverAnalyticsEvents, condition)
    : batchDelete(serverAnalyticsEvents, condition);
}

async function cleanupPixelEvents(
  cutoffDate: Date,
  dryRun: boolean
): Promise<number> {
  const condition = lt(pixelEvents.createdAt, cutoffDate);
  return dryRun
    ? countRows(pixelEvents, condition)
    : batchDelete(pixelEvents, condition);
}

async function cleanupStripeWebhookEvents(
  cutoffDate: Date,
  dryRun: boolean
): Promise<number> {
  const condition = and(
    isNotNull(stripeWebhookEvents.processedAt),
    lt(stripeWebhookEvents.createdAt, cutoffDate)
  )!;
  return dryRun
    ? countRows(stripeWebhookEvents, condition)
    : batchDelete(stripeWebhookEvents, condition);
}

async function cleanupWebhookEvents(
  cutoffDate: Date,
  dryRun: boolean
): Promise<number> {
  const condition = and(
    eq(webhookEvents.processed, true),
    lt(webhookEvents.createdAt, cutoffDate)
  )!;
  return dryRun
    ? countRows(webhookEvents, condition)
    : batchDelete(webhookEvents, condition);
}

async function cleanupNotificationDeliveryLog(
  cutoffDate: Date,
  dryRun: boolean
): Promise<number> {
  const condition = lt(notificationDeliveryLog.createdAt, cutoffDate);
  return dryRun
    ? countRows(notificationDeliveryLog, condition)
    : batchDelete(notificationDeliveryLog, condition);
}

async function cleanupEmailEngagement(
  cutoffDate: Date,
  dryRun: boolean
): Promise<number> {
  const condition = lt(emailEngagement.createdAt, cutoffDate);
  return dryRun
    ? countRows(emailEngagement, condition)
    : batchDelete(emailEngagement, condition);
}

async function cleanupChatMessages(
  chatCutoffDate: Date,
  dryRun: boolean
): Promise<number> {
  const condition = lt(chatMessages.createdAt, chatCutoffDate);
  return dryRun
    ? countRows(chatMessages, condition)
    : batchDelete(chatMessages, condition);
}

async function cleanupChatAuditLog(
  chatCutoffDate: Date,
  dryRun: boolean
): Promise<number> {
  const condition = lt(chatAuditLog.createdAt, chatCutoffDate);
  return dryRun
    ? countRows(chatAuditLog, condition)
    : batchDelete(chatAuditLog, condition);
}

async function cleanupBillingAuditLog(
  cutoffDate: Date,
  dryRun: boolean
): Promise<number> {
  const condition = lt(billingAuditLog.createdAt, cutoffDate);
  return dryRun
    ? countRows(billingAuditLog, condition)
    : batchDelete(billingAuditLog, condition);
}

async function cleanupAdminAuditLog(
  cutoffDate: Date,
  dryRun: boolean
): Promise<number> {
  const condition = lt(adminAuditLog.createdAt, cutoffDate);
  return dryRun
    ? countRows(adminAuditLog, condition)
    : batchDelete(adminAuditLog, condition);
}

async function cleanupIngestionJobs(
  cutoffDate: Date,
  dryRun: boolean
): Promise<number> {
  const condition = and(
    inArray(ingestionJobs.status, ['succeeded', 'failed']),
    lt(ingestionJobs.createdAt, cutoffDate)
  )!;
  return dryRun
    ? countRows(ingestionJobs, condition)
    : batchDelete(ingestionJobs, condition);
}

async function cleanupExpiredUnsubscribeTokens(
  dryRun: boolean
): Promise<number> {
  const condition = lt(unsubscribeTokens.expiresAt, drizzleSql`NOW()`);
  return dryRun
    ? countRows(unsubscribeTokens, condition)
    : batchDelete(unsubscribeTokens, condition);
}

async function cleanupExpiredEmailSendAttribution(
  dryRun: boolean
): Promise<number> {
  const condition = lt(emailSendAttribution.expiresAt, drizzleSql`NOW()`);
  return dryRun
    ? countRows(emailSendAttribution, condition)
    : batchDelete(emailSendAttribution, condition);
}

async function cleanupExpiredEmailSuppressions(
  dryRun: boolean
): Promise<number> {
  const condition = and(
    isNotNull(emailSuppressions.expiresAt),
    lt(emailSuppressions.expiresAt, drizzleSql`NOW()`)
  )!;
  return dryRun
    ? countRows(emailSuppressions, condition)
    : batchDelete(emailSuppressions, condition);
}

/**
 * Run the full data retention cleanup.
 * Deletes all analytics data older than the configured retention period.
 */
export async function runDataRetentionCleanup(options?: {
  retentionDays?: number;
  dryRun?: boolean;
}): Promise<RetentionCleanupResult> {
  const startTime = Date.now();
  const retentionDays = options?.retentionDays ?? getRetentionDays();
  const cutoffDate = getRetentionCutoffDate(retentionDays);
  const chatCutoffDate = getRetentionCutoffDate(CHAT_RETENTION_DAYS);
  const dryRun = options?.dryRun ?? false;

  Sentry.addBreadcrumb({
    category: 'data-retention',
    message: `Starting cleanup (dry run: ${dryRun})`,
    level: 'info',
    data: {
      retentionDays,
      cutoffDate: cutoffDate.toISOString(),
      chatCutoffDate: chatCutoffDate.toISOString(),
    },
  });

  // Run all cleanups concurrently
  const [
    clickEventsDeleted,
    audienceMembersDeleted,
    notificationSubscriptionsDeleted,
    serverAnalyticsEventsDeleted,
    pixelEventsDeleted,
    stripeWebhookEventsDeleted,
    webhookEventsDeleted,
    notificationDeliveryLogDeleted,
    emailEngagementDeleted,
    chatMessagesDeleted,
    chatAuditLogDeleted,
    billingAuditLogDeleted,
    adminAuditLogDeleted,
    ingestionJobsDeleted,
    unsubscribeTokensDeleted,
    emailSendAttributionDeleted,
    emailSuppressionsDeleted,
  ] = await Promise.all([
    cleanupClickEvents(cutoffDate, dryRun),
    cleanupAudienceMembers(cutoffDate, dryRun),
    cleanupNotificationSubscriptions(cutoffDate, dryRun),
    cleanupServerAnalyticsEvents(cutoffDate, dryRun),
    cleanupPixelEvents(cutoffDate, dryRun),
    cleanupStripeWebhookEvents(cutoffDate, dryRun),
    cleanupWebhookEvents(cutoffDate, dryRun),
    cleanupNotificationDeliveryLog(cutoffDate, dryRun),
    cleanupEmailEngagement(cutoffDate, dryRun),
    cleanupChatMessages(chatCutoffDate, dryRun),
    cleanupChatAuditLog(chatCutoffDate, dryRun),
    cleanupBillingAuditLog(cutoffDate, dryRun),
    cleanupAdminAuditLog(cutoffDate, dryRun),
    cleanupIngestionJobs(cutoffDate, dryRun),
    cleanupExpiredUnsubscribeTokens(dryRun),
    cleanupExpiredEmailSendAttribution(dryRun),
    cleanupExpiredEmailSuppressions(dryRun),
  ]);

  const duration = Date.now() - startTime;

  const result: RetentionCleanupResult = {
    clickEventsDeleted,
    audienceMembersDeleted,
    notificationSubscriptionsDeleted,
    serverAnalyticsEventsDeleted,
    pixelEventsDeleted,
    stripeWebhookEventsDeleted,
    webhookEventsDeleted,
    notificationDeliveryLogDeleted,
    emailEngagementDeleted,
    chatMessagesDeleted,
    chatAuditLogDeleted,
    billingAuditLogDeleted,
    adminAuditLogDeleted,
    ingestionJobsDeleted,
    unsubscribeTokensDeleted,
    emailSendAttributionDeleted,
    emailSuppressionsDeleted,
    cutoffDate,
    chatCutoffDate,
    retentionDays,
    duration,
  };

  Sentry.addBreadcrumb({
    category: 'data-retention',
    message: 'Cleanup complete',
    level: 'info',
    data: {
      ...result,
      cutoffDate: result.cutoffDate.toISOString(),
      chatCutoffDate: result.chatCutoffDate.toISOString(),
      dryRun,
    },
  });

  return result;
}

/**
 * Get statistics about data that would be affected by retention cleanup
 */
export async function getRetentionStats(retentionDays?: number) {
  const result = await runDataRetentionCleanup({
    retentionDays,
    dryRun: true,
  });
  return result;
}

/** Bounds one run; the next day continues where this one stopped. */
const PIXEL_IP_MAX_BATCHES = 50;
const PIXEL_IP_MAX_AGE_HOURS = 48;

/**
 * Removes raw visitor IPs from pixel events once ad platform forwarding is
 * long complete. `ip_hash` stays for analytics and deduplication. Runs daily
 * inside `/api/cron/daily-maintenance`.
 */
export async function purgeOldPixelIps(): Promise<{ purged: number }> {
  let purged = 0;
  for (let batch = 0; batch < PIXEL_IP_MAX_BATCHES; batch += 1) {
    // PostgreSQL has no LIMIT in UPDATE, so pick the rows in a subquery.
    const result = await db.execute(
      drizzleSql`UPDATE pixel_events
        SET client_ip = NULL
        WHERE id IN (
          SELECT id FROM pixel_events
          WHERE client_ip IS NOT NULL
            AND created_at < NOW() - INTERVAL '1 hour' * ${PIXEL_IP_MAX_AGE_HOURS}
          LIMIT ${BATCH_SIZE}
        )`
    );
    const count = result.rowCount ?? 0;
    purged += count;
    if (count < BATCH_SIZE) break;
  }
  return { purged };
}
