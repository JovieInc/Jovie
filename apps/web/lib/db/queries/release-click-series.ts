import { sql as drizzleSql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { clickEvents } from '@/lib/db/schema/analytics';
import { sqlTimestamp } from '@/lib/db/sql-helpers';

/**
 * Per-day smart-link click series for the trailing 7 days, per release.
 * Each series has 7 entries, oldest first, zero-filled (UTC days). Releases
 * with no events are absent from the map; callers hide the sparkline.
 */
export async function getWeeklyReleaseClickSeries(
  creatorProfileId: string
): Promise<Map<string, number[]>> {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - 6);

  const result = await db.execute<{
    release_id: string;
    day: string;
    clicks: string | number;
  }>(
    drizzleSql`
      select
        ${clickEvents.metadata} ->> 'contentId' as release_id,
        to_char(date_trunc('day', ${clickEvents.createdAt} at time zone 'UTC'), 'YYYY-MM-DD') as day,
        count(*) as clicks
      from ${clickEvents}
      where ${clickEvents.creatorProfileId} = ${creatorProfileId}
        and ${clickEvents.isBot} = false
        and ${clickEvents.createdAt} >= ${sqlTimestamp(start)}
        and ${clickEvents.metadata} ->> 'contentType' = 'release'
        and ${clickEvents.metadata} ->> 'contentId' is not null
      group by release_id, day
    `
  );

  const dayIndex = new Map<string, number>();
  for (let i = 0; i < 7; i++) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    dayIndex.set(d.toISOString().slice(0, 10), i);
  }

  const series = new Map<string, number[]>();
  for (const row of result.rows ?? []) {
    const idx = dayIndex.get(row.day);
    if (!row.release_id || idx === undefined) continue;
    const arr = series.get(row.release_id) ?? new Array<number>(7).fill(0);
    arr[idx] = Number(row.clicks);
    series.set(row.release_id, arr);
  }
  return series;
}
