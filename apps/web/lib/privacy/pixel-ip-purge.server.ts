import 'server-only';

import { sql as drizzleSql } from 'drizzle-orm';
import { db } from '@/lib/db';

const BATCH_SIZE = 1000;
/** Bounds one run; the next day continues where this one stopped. */
const MAX_BATCHES = 50;
const PURGE_THRESHOLD_HOURS = 48;

/**
 * Remove raw visitor IPs from pixel events once ad platform forwarding is
 * long complete. `ip_hash` stays for analytics and deduplication.
 *
 * Runs daily inside `/api/cron/daily-maintenance`.
 */
export async function purgeOldPixelIps(): Promise<{ purged: number }> {
  let purged = 0;
  for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
    // PostgreSQL has no LIMIT in UPDATE, so pick the rows in a subquery.
    const result = await db.execute(
      drizzleSql`UPDATE pixel_events
        SET client_ip = NULL
        WHERE id IN (
          SELECT id FROM pixel_events
          WHERE client_ip IS NOT NULL
            AND created_at < NOW() - INTERVAL '1 hour' * ${PURGE_THRESHOLD_HOURS}
          LIMIT ${BATCH_SIZE}
        )`
    );
    const count = result.rowCount ?? 0;
    purged += count;
    if (count < BATCH_SIZE) break;
  }
  return { purged };
}
