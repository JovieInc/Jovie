import 'server-only';

import { and, sql as drizzleSql, gte, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { serverAnalyticsEvents } from '@/lib/db/schema/analytics';
import {
  ALL_COMPANY_FUNNEL_EVENT_NAMES,
  type BillingFunnelCounts,
  buildBillingFunnelCounts,
} from './billing-funnel';

/**
 * Count durable billing/claim funnel events over the trailing 7 days.
 * Missing rows are measured zero, never unknown — the ledger is the source.
 */
export async function getBillingFunnelCounts(
  now = new Date()
): Promise<BillingFunnelCounts> {
  const since = new Date(now.getTime() - 7 * 24 * 3_600_000);
  const rows = await db
    .select({
      eventName: serverAnalyticsEvents.eventName,
      count: drizzleSql<number>`count(*)::int`,
    })
    .from(serverAnalyticsEvents)
    .where(
      and(
        inArray(serverAnalyticsEvents.eventName, [
          ...ALL_COMPANY_FUNNEL_EVENT_NAMES,
        ]),
        gte(serverAnalyticsEvents.occurredAt, since)
      )
    )
    .groupBy(serverAnalyticsEvents.eventName);

  const counts: Record<string, number> = {};
  for (const row of rows) {
    counts[row.eventName] = Number(row.count) || 0;
  }
  return buildBillingFunnelCounts(counts, now.toISOString());
}
