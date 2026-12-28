import 'server-only';

import { sql as drizzleSql } from 'drizzle-orm';
import { unstable_cache } from 'next/cache';
import { db } from '@/lib/db';
import { trackServerEvent } from '@/lib/server-analytics';

/**
 * The song page is shown once per artist to a returning fan (JOV-6564). It
 * decides its own end: of the first 200 such visits, at least 95% must end in
 * a Listen tap. Below that every returning fan goes back to skipping.
 */
export const RETURNING_FAN_VISITS = 200;
export const RETURNING_FAN_MIN_LISTEN_RATE = 0.95;
/** The last counted visit still gets this long to tap Listen. */
export const RETURNING_FAN_SETTLE_MS = 30 * 60_000;

export type ReturningFanState = 'counting' | 'kept' | 'ended';
export interface ReturningFanCount {
  readonly seen: number;
  readonly listened: number;
  readonly lastSeenAt: Date | null;
}

export function decideReturningFan(
  { seen, listened, lastSeenAt }: ReturningFanCount,
  now = Date.now()
): ReturningFanState {
  if (seen < RETURNING_FAN_VISITS || !lastSeenAt) return 'counting';
  if (now - lastSeenAt.getTime() < RETURNING_FAN_SETTLE_MS) return 'counting';
  return listened / seen >= RETURNING_FAN_MIN_LISTEN_RATE ? 'kept' : 'ended';
}

export async function readReturningFanCount(): Promise<ReturningFanCount> {
  const result = await db.execute<{
    seen: number | string;
    listened: number | string;
    last_seen_at: string | Date | null;
  }>(drizzleSql`
    WITH visits AS (
      SELECT properties ->> 'visit_id' AS visit_id, occurred_at
      FROM server_analytics_events
      WHERE event_name = 'returning_fan_alerts_seen'
      ORDER BY occurred_at
      LIMIT ${RETURNING_FAN_VISITS}
    )
    SELECT
      count(*)::int AS seen,
      count(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM server_analytics_events tap
        WHERE tap.event_identity =
          'returning-fan:' || visits.visit_id || ':listened'
      ))::int AS listened,
      max(occurred_at) AS last_seen_at
    FROM visits
  `);
  const row = result.rows[0];
  return {
    seen: Number(row?.seen ?? 0),
    listened: Number(row?.listened ?? 0),
    lastSeenAt: row?.last_seen_at ? new Date(row.last_seen_at) : null,
  };
}

const readState = unstable_cache(
  async () => decideReturningFan(await readReturningFanCount()),
  ['returning-fan-alerts-state'],
  { revalidate: 600 }
);

/** Unreadable count: skip to the fan's service, exactly as before. */
export async function getReturningFanState(): Promise<ReturningFanState> {
  try {
    return await readState();
  } catch {
    return 'ended';
  }
}

/** The numbers behind the state, for the internal funnel read. */
export async function getReturningFanReport(now = Date.now()) {
  const count = await readReturningFanCount();
  return { ...count, state: decideReturningFan(count, now) };
}

const EVENTS = {
  seen: 'returning_fan_alerts_seen',
  listened: 'returning_fan_listened',
} as const;

/** One row per visit and step, whatever the browser repeats. */
export async function recordReturningFan(
  step: keyof typeof EVENTS,
  visit: string
): Promise<void> {
  await trackServerEvent(EVENTS[step], { visit_id: visit }, undefined, {
    eventIdentity: `returning-fan:${visit}:${step}`,
  });
}
