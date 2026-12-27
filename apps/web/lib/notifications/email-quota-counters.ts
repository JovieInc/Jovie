/**
 * SQL for the per-creator email quota counters (creator_email_quotas).
 *
 * Every counter change is computed in SQL against the row's own reset times,
 * never written back from an earlier read: a stale copy would erase
 * reservations made since and let sends past the cap (formal model
 * scripts/formal/models/fan-notification-send.tla.ts, quota cases).
 */

import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { creatorEmailQuotas } from '@/lib/db/schema/sender';
import { captureWarning } from '@/lib/error-tracking';
import { logger } from '@/lib/utils/logger';

/**
 * Get the start of the next day in UTC
 */
export function getStartOfNextDay(date: Date = new Date()): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + 1);
  next.setUTCHours(0, 0, 0, 0);
  return next;
}

/**
 * Get the start of the next month in UTC
 */
export function getStartOfNextMonth(date: Date = new Date()): Date {
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + 1);
  next.setUTCDate(1);
  next.setUTCHours(0, 0, 0, 0);
  return next;
}

const sqlTimestamp = (date: Date) =>
  drizzleSql`${date.toISOString()}::timestamp`;

/** Daily reset that only fires if the row's own period has ended. */
export function dailyResetSet(now: Date) {
  const expired = drizzleSql`${creatorEmailQuotas.dailyResetAt} < ${sqlTimestamp(now)}`;
  return {
    dailySent: drizzleSql`case when ${expired} then 0 else ${creatorEmailQuotas.dailySent} end`,
    dailyResetAt: drizzleSql`case when ${expired} then ${sqlTimestamp(getStartOfNextDay(now))} else ${creatorEmailQuotas.dailyResetAt} end`,
  };
}

/** Monthly reset that only fires if the row's own period has ended. */
export function monthlyResetSet(now: Date) {
  const expired = drizzleSql`${creatorEmailQuotas.monthlyResetAt} < ${sqlTimestamp(now)}`;
  return {
    monthlySent: drizzleSql`case when ${expired} then 0 else ${creatorEmailQuotas.monthlySent} end`,
    monthlyResetAt: drizzleSql`case when ${expired} then ${sqlTimestamp(getStartOfNextMonth(now))} else ${creatorEmailQuotas.monthlyResetAt} end`,
  };
}

/**
 * The conditional reservation of one email: `set` takes one from each counter
 * (restarting a period that has ended) and `belowLimits` only matches while
 * both counters are below their limits, so the UPDATE is the gate.
 */
export function emailQuotaReservation(now: Date) {
  const q = creatorEmailQuotas;
  const nowSql = sqlTimestamp(now);
  const dailyExpired = drizzleSql`${q.dailyResetAt} < ${nowSql}`;
  const monthlyExpired = drizzleSql`${q.monthlyResetAt} < ${nowSql}`;
  return {
    set: {
      dailySent: drizzleSql`case when ${dailyExpired} then 1 else ${q.dailySent} + 1 end`,
      dailyResetAt: drizzleSql`case when ${dailyExpired} then ${sqlTimestamp(getStartOfNextDay(now))} else ${q.dailyResetAt} end`,
      monthlySent: drizzleSql`case when ${monthlyExpired} then 1 else ${q.monthlySent} + 1 end`,
      monthlyResetAt: drizzleSql`case when ${monthlyExpired} then ${sqlTimestamp(getStartOfNextMonth(now))} else ${q.monthlyResetAt} end`,
      updatedAt: now,
    },
    belowLimits: and(
      drizzleSql`(case when ${dailyExpired} then 0 else ${q.dailySent} end) < ${q.dailyLimit}`,
      drizzleSql`(case when ${monthlyExpired} then 0 else ${q.monthlySent} end) < ${q.monthlyLimit}`
    ),
  };
}

/**
 * Return a reservation for a send that certainly did not happen (the gateway
 * skipped it before any provider call). Never goes below zero.
 */
export async function releaseEmailQuota(
  creatorProfileId: string
): Promise<void> {
  try {
    await db
      .update(creatorEmailQuotas)
      .set({
        dailySent: drizzleSql`greatest(${creatorEmailQuotas.dailySent} - 1, 0)`,
        monthlySent: drizzleSql`greatest(${creatorEmailQuotas.monthlySent} - 1, 0)`,
        updatedAt: new Date(),
      })
      .where(eq(creatorEmailQuotas.creatorProfileId, creatorProfileId));
  } catch (error) {
    void captureWarning(
      '[quota] Failed to release an unused reservation',
      undefined,
      { operation: 'notifications/email-quota-counters' }
    );

    // Keeping the reservation only makes the cap stricter.
    logger.warn('[quota] Failed to release an unused reservation', {
      creatorProfileId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}
