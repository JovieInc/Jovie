import { sql as drizzleSql, type SQL } from 'drizzle-orm';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { db } from '@/lib/db';
import { unwrapPgError } from '@/lib/db/errors';

export const BATCH_SIZE = 1000;
const DEADLOCK_RETRY_DELAY_MS = 25;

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
export async function batchDelete(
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
