import { and, sql as drizzleSql, eq, lt } from 'drizzle-orm';
import type { ReleaseEmailCanaryScope } from '@/lib/canaries/release-email';
import { db } from '@/lib/db';
import { fanReleaseNotifications } from '@/lib/db/schema/dsp-enrichment';
import { isSmsSubscriptionSql } from '@/lib/db/schema/notification-subscription-sql';
import { logger } from '@/lib/utils/logger';

/**
 * Status writes on fan_release_notifications rows for the release sender:
 * stuck-row recovery, the claim, and fenced status writes (formal model
 * scripts/formal/models/fan-notification-send.tla.ts).
 */

/**
 * Twilio Messages takes no idempotency key, so a stuck SMS row may already
 * have reached the fan. Recovery fails it instead of sending it again: a fan
 * gets at most one text per notification (formal model
 * scripts/formal/models/fan-notification-send.tla.ts).
 */
export const SMS_OUTCOME_UNKNOWN_ERROR =
  'SMS send outcome unknown after a timeout; not retried because the SMS provider takes no idempotency key';

/** Provider idempotency key: a retried email for one notification is one email. */
export function releaseNotificationIdempotencyKey(
  notificationId: string
): string {
  return `fan-release-notification:${notificationId}`;
}

/**
 * Whose status write this is. A decision taken before the claim only lands on
 * a row that is still pending; a write after the claim only lands while this
 * sender still holds the claim (status 'sending' with its claim timestamp), so
 * a stale sender can never overwrite a newer claim or a finished row.
 */
export type StatusWriteGuard =
  | { readonly holder: 'unclaimed' }
  | { readonly holder: 'claim'; readonly claimedAt: Date };

export const UNCLAIMED: StatusWriteGuard = { holder: 'unclaimed' };

export async function recoverStuckNotifications(
  now: Date,
  timeoutThreshold: Date,
  canaryScope: ReleaseEmailCanaryScope | null
): Promise<number> {
  // Email rows go back to pending (the provider dedups the retry by its
  // idempotency key); SMS rows fail, since the text may already be out.
  const smsRow = isSmsSubscriptionSql(
    fanReleaseNotifications.notificationSubscriptionId
  );
  const recoveredRows = await db
    .update(fanReleaseNotifications)
    .set({
      status: drizzleSql`case when ${smsRow} then 'failed'::release_notification_status else 'pending'::release_notification_status end`,
      error: drizzleSql`case when ${smsRow} then ${SMS_OUTCOME_UNKNOWN_ERROR} else ${fanReleaseNotifications.error} end`,
      updatedAt: now,
    })
    .where(
      and(
        eq(fanReleaseNotifications.status, 'sending'),
        lt(fanReleaseNotifications.updatedAt, timeoutThreshold),
        canaryScope
          ? eq(
              fanReleaseNotifications.creatorProfileId,
              canaryScope.creatorProfileId
            )
          : undefined
      )
    )
    .returning({ id: fanReleaseNotifications.id });

  return recoveredRows.length;
}

export async function claimNotification(
  notificationId: string,
  now: Date
): Promise<boolean> {
  const claimed = await db
    .update(fanReleaseNotifications)
    .set({ status: 'sending', updatedAt: now })
    .where(
      and(
        eq(fanReleaseNotifications.id, notificationId),
        eq(fanReleaseNotifications.status, 'pending')
      )
    )
    .returning({ id: fanReleaseNotifications.id });

  return claimed.length > 0;
}

export async function updateNotificationStatus(
  notificationId: string,
  now: Date,
  status: 'pending' | 'sent' | 'failed' | 'cancelled',
  error: string | null | undefined,
  guard: StatusWriteGuard
): Promise<boolean> {
  const written = await db
    .update(fanReleaseNotifications)
    .set({
      status,
      ...(status === 'pending' && {
        scheduledFor: new Date(now.getTime() + 15 * 60_000),
      }),
      sentAt: status === 'sent' ? now : null,
      error: error ?? null,
      updatedAt: now,
    })
    .where(
      and(
        eq(fanReleaseNotifications.id, notificationId),
        guard.holder === 'claim'
          ? and(
              eq(fanReleaseNotifications.status, 'sending'),
              eq(fanReleaseNotifications.updatedAt, guard.claimedAt)
            )
          : eq(fanReleaseNotifications.status, 'pending')
      )
    )
    .returning({ id: fanReleaseNotifications.id });

  if (written.length === 0) {
    logger.warn(
      '[send-release-notifications] Status write skipped: row no longer held by this sender',
      { notificationId, status, holder: guard.holder }
    );
    return false;
  }
  return true;
}
