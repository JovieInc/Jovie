import 'server-only';

import { sql as drizzleSql, eq, lte, type SQL } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { artistDailySnapshots as artist } from '@/lib/db/schema/artist-daily-snapshots';
import { trackDailySnapshots as track } from '@/lib/db/schema/track-daily-snapshots';
import { env } from '@/lib/env-server';
import { getRedisClient } from '@/lib/rate-limit/redis-limiter';
import { isStagingLikeEnvironment } from '@/lib/startup/db-host-guard';
import { batchDelete } from './retention-batch';

const REPORT_KEY = 'retention:youtube-snapshots:production:v1';

export interface YouTubeRetentionResult {
  countsOnly: boolean;
  artistSnapshots: number;
  trackSnapshots: number;
}

export async function runYouTubeRetention(
  countRows: (table: PgTable, condition: SQL) => Promise<number>
): Promise<YouTubeRetentionResult> {
  // Staging reads production's database. Only production itself deletes, and
  // only once its own count is recorded; every other place just counts.
  const production =
    env.VERCEL_ENV === 'production' && !isStagingLikeEnvironment(env);
  const redis = production ? getRedisClient() : null;
  if (production && !redis) {
    throw new Error('YouTube retention receipt unavailable');
  }
  const countsOnly = !redis || (await redis.get(REPORT_KEY)) == null;
  const cutoff = new Date(Date.now() - 28 * 86_400_000);
  const apply = countsOnly ? countRows : batchDelete;
  const artistSnapshots = await apply(
    artist,
    drizzleSql`${eq(artist.source, 'youtube')} AND ${lte(artist.fetchedAt, cutoff)}`
  );
  const trackSnapshots = await apply(
    track,
    drizzleSql`${eq(track.source, 'youtube_views')} AND ${lte(track.fetchedAt, cutoff)}`
  );
  const result = { countsOnly, artistSnapshots, trackSnapshots };
  if (redis && countsOnly && (await redis.set(REPORT_KEY, result)) !== 'OK') {
    throw new Error('YouTube retention report was not recorded');
  }
  return result;
}
