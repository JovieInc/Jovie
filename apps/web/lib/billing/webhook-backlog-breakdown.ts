/**
 * What the unprocessed Stripe webhook backlog is made of: rows per event type
 * and per `payload->>'livemode'`, for the authorized /api/billing/health body.
 *
 * Read only: one grouped SELECT on stripe_webhook_events. No writes, no Stripe
 * calls, and nothing per row (no ids, customers, emails or payload fields
 * beyond livemode) leaves the query.
 */

import { and, sql as drizzleSql, isNull } from 'drizzle-orm';
import { stripeWebhookEvents } from '@/lib/db/schema/billing';
import { sqlTimestamp } from '@/lib/db/sql-helpers';
import { captureError } from '@/lib/error-tracking';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import { toISOStringOrNull } from '@/lib/utils/date';
import { parseDate } from '@/lib/utils/date-formatting';
import { logger } from '@/lib/utils/logger';

export const BACKLOG_BREAKDOWN_TYPE_LIMIT = 20;

export interface LivemodeCounts {
  /** `payload.livemode` is true. */
  live: number;
  /** `payload.livemode` is false. */
  test: number;
  /** `payload.livemode` is missing or not a boolean. */
  unknown: number;
}

export interface UnprocessedWebhookTypeCount extends LivemodeCounts {
  type: string;
  count: number;
}

export interface UnprocessedWebhookBreakdown {
  total: number;
  livemode: LivemodeCounts;
  oldestCreatedAt: string | null;
  newestCreatedAt: string | null;
  /** Distinct event types in the backlog, before the cap. */
  typeCount: number;
  /** Top types by row count, at most BACKLOG_BREAKDOWN_TYPE_LIMIT. */
  types: UnprocessedWebhookTypeCount[];
  /** Types and rows left out by the cap (still counted in total). */
  omittedTypeCount: number;
  omittedCount: number;
}

export interface UnprocessedWebhookGroupRow {
  type: string | null;
  livemode: string | null;
  count: number | string;
  oldestCreatedAt: Date | string | null;
  newestCreatedAt: Date | string | null;
}

/**
 * The route's definition of "unprocessed": never processed and older than
 * the stuck threshold. Shared so the breakdown total equals
 * `metrics.unprocessedWebhookCount`.
 */
export function unprocessedWebhookFilter(staleBefore: Date) {
  return and(
    isNull(stripeWebhookEvents.processedAt),
    drizzleSql`${stripeWebhookEvents.createdAt} < ${sqlTimestamp(staleBefore)}`
  );
}

function livemodeKey(value: string | null): keyof LivemodeCounts {
  if (value === 'true') return 'live';
  if (value === 'false') return 'test';
  return 'unknown';
}

function pickTime(
  current: Date | null,
  candidate: Date | string | null,
  pick: 'min' | 'max'
): Date | null {
  const parsed = parseDate(candidate);
  if (!parsed) return current;
  if (!current) return parsed;
  const earlier = parsed.getTime() < current.getTime();
  return (pick === 'min') === earlier ? parsed : current;
}

/** Pure: grouped (type, livemode) rows to the capped response shape. */
export function summarizeUnprocessedWebhookRows(
  rows: readonly UnprocessedWebhookGroupRow[],
  limit = BACKLOG_BREAKDOWN_TYPE_LIMIT
): UnprocessedWebhookBreakdown {
  const livemode: LivemodeCounts = { live: 0, test: 0, unknown: 0 };
  const byType = new Map<string, UnprocessedWebhookTypeCount>();
  let oldest: Date | null = null;
  let newest: Date | null = null;

  for (const row of rows) {
    const count = Number(row.count) || 0;
    if (count <= 0) continue;
    const key = livemodeKey(row.livemode);
    const type = row.type || 'unknown';
    const entry = byType.get(type) ?? {
      type,
      count: 0,
      live: 0,
      test: 0,
      unknown: 0,
    };
    entry.count += count;
    entry[key] += count;
    byType.set(type, entry);
    livemode[key] += count;
    oldest = pickTime(oldest, row.oldestCreatedAt, 'min');
    newest = pickTime(newest, row.newestCreatedAt, 'max');
  }

  const sorted = [...byType.values()].sort(
    (a, b) => b.count - a.count || a.type.localeCompare(b.type)
  );
  const types = sorted.slice(0, limit);
  const omitted = sorted.slice(limit);

  return {
    total: livemode.live + livemode.test + livemode.unknown,
    livemode,
    oldestCreatedAt: toISOStringOrNull(oldest),
    newestCreatedAt: toISOStringOrNull(newest),
    typeCount: sorted.length,
    types,
    omittedTypeCount: omitted.length,
    omittedCount: omitted.reduce((sum, entry) => sum + entry.count, 0),
  };
}

/**
 * One grouped SELECT. A failed read returns null (logged) so the rest of the
 * health body still reports; the null is visible in the response and log.
 */
export async function readUnprocessedWebhookBreakdown(
  staleBefore: Date
): Promise<UnprocessedWebhookBreakdown | null> {
  const livemodeExpr = drizzleSql<
    string | null
  >`${stripeWebhookEvents.payload}->>'livemode'`;
  try {
    const rows = await withSystemIngestionSession(tx =>
      tx
        .select({
          type: stripeWebhookEvents.type,
          livemode: livemodeExpr,
          count: drizzleSql<number>`count(*)`,
          oldestCreatedAt: drizzleSql<
            Date | string | null
          >`min(${stripeWebhookEvents.createdAt})`,
          newestCreatedAt: drizzleSql<
            Date | string | null
          >`max(${stripeWebhookEvents.createdAt})`,
        })
        .from(stripeWebhookEvents)
        .where(unprocessedWebhookFilter(staleBefore))
        .groupBy(stripeWebhookEvents.type, livemodeExpr)
    );
    return summarizeUnprocessedWebhookRows(rows);
  } catch (error) {
    void captureError(
      '[billing-health] Unprocessed webhook breakdown failed',
      undefined,
      { operation: 'billing/webhook-backlog-breakdown' }
    );

    logger.error(
      '[billing-health] Unprocessed webhook breakdown failed',
      error
    );
    return null;
  }
}
