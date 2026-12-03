import 'server-only';

import { sql as drizzleSql } from 'drizzle-orm';
import { getRetentionCutoffDate } from '@/lib/analytics/data-retention';
import { db } from '@/lib/db';
import { trackServerEvent } from '@/lib/server-analytics';

const BATCH_SIZE = 50;
const DELIVERY_BUDGET_MS = 25_000;
// Live Stripe webhook delivery can retry for three days.
const STRIPE_RETRY_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

interface TrialAnalyticsRow extends Record<string, unknown> {
  trial_id: string;
  event_name: 'trial_started' | 'trial_expired' | 'trial_converted';
  occurred_at: Date | string;
  event_identity: string;
}

/** Deliver missing receipts from persisted trial timestamps. */
export async function reconcileTrialAnalytics(asOf = new Date()) {
  const cutoff = getRetentionCutoffDate();
  const settledBefore = new Date(asOf.getTime() - STRIPE_RETRY_WINDOW_MS);
  // The trial is one-time per account. A domain-scoped hash ties its events
  // together without putting the account ID in the analytics ledger.
  const { rows } = await db.execute<TrialAnalyticsRow>(drizzleSql`
    WITH trial_windows AS (
      SELECT
        trial_started_at AT TIME ZONE 'UTC' AS started_at,
        trial_ends_at AT TIME ZONE 'UTC' AS ends_at,
        trial_converted_at AT TIME ZONE 'UTC' AS converted_at,
        plan,
        encode(sha256(convert_to(${'trial:'} || id::text, 'UTF8')), 'hex') AS trial_id
      FROM users
      WHERE deleted_at IS NULL
        AND trial_started_at < trial_ends_at
        AND trial_ends_at >= (${cutoff.toISOString()}::timestamptz AT TIME ZONE 'UTC')
    ), candidates AS (
      SELECT trial_id, event_name, occurred_at,
        event_name || ':' || trial_id AS event_identity
      FROM trial_windows
      CROSS JOIN LATERAL (
        VALUES
          ('trial_started', started_at),
          ('trial_converted', CASE
            WHEN converted_at >= started_at AND converted_at < ends_at
              AND converted_at <= ${settledBefore.toISOString()}::timestamptz THEN converted_at
          END),
          ('trial_expired', CASE
            WHEN converted_at IS NULL AND plan = ${'trial'}
              AND ends_at <= ${settledBefore.toISOString()}::timestamptz THEN ends_at
          END)
      ) AS event(event_name, occurred_at)
      WHERE occurred_at BETWEEN ${cutoff.toISOString()}::timestamptz AND ${asOf.toISOString()}::timestamptz
    )
    SELECT trial_id, event_name, occurred_at, event_identity
    FROM candidates
    WHERE NOT EXISTS (
      SELECT 1
      FROM server_analytics_events
      WHERE server_analytics_events.event_identity = candidates.event_identity
    )
    ORDER BY occurred_at, event_identity
    LIMIT ${BATCH_SIZE}
  `);

  // The writer's unique identity keeps overlapping runs safe. A failed
  // delivery stays eligible for the next pass, while completed rows drain.
  const deliveryDeadline = Date.now() + DELIVERY_BUDGET_MS;
  let delivered = 0;
  for (const row of rows) {
    if (Date.now() >= deliveryDeadline) break;
    const delivery = await trackServerEvent(
      row.event_name,
      { trial_id: row.trial_id },
      undefined,
      {
        eventIdentity: row.event_identity,
        occurredAt: new Date(row.occurred_at),
      }
    );
    if (!delivery.ok) {
      throw new Error(`trial_analytics_delivery_failed:${delivery.error}`);
    }
    delivered += 1;
  }

  return {
    delivered,
    batchLimitReached: delivered < rows.length || rows.length === BATCH_SIZE,
  };
}
