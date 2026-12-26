import { PGlite } from '@electric-sql/pglite';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { afterAll, expect, it, vi } from 'vitest';
import {
  getRetentionCutoffDate,
  runDataRetentionCleanup,
} from '@/lib/analytics/data-retention';
import { notificationSubscriptions } from '@/lib/db/schema/analytics';

const client = await PGlite.create();
const dialect = new PgDialect();
afterAll(() => client.close());

// Run the real subscription queries in disposable Postgres. Other retention
// tables are empty for this test.
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: (table: unknown) => ({
        where: async (condition: SQL) => {
          if (table !== notificationSubscriptions) return [];
          const { sql, params } = dialect.sqlToQuery(condition);
          return (
            await client.query(
              `SELECT count(*) FROM notification_subscriptions WHERE ${sql}`,
              params
            )
          ).rows;
        },
      }),
    }),
    execute: async (statement: SQL) => {
      const { sql, params } = dialect.sqlToQuery(statement);
      if (!sql.startsWith('DELETE FROM "notification_subscriptions"'))
        return { rowCount: 0 };
      return { rowCount: (await client.query(sql, params)).affectedRows };
    },
  },
}));

it('previews and deletes only old pending or unsubscribed fans', async () => {
  await client.exec(`CREATE TABLE notification_subscriptions (
    id text, created_at timestamp, confirmed_at timestamp, unsubscribed_at timestamp
  )`);
  await client.query(
    `INSERT INTO notification_subscriptions VALUES
      ('active', $1::timestamp - interval '1 day', $1, NULL),
      ('pending', $1::timestamp - interval '1 day', NULL, NULL),
      ('unsubscribed', $1::timestamp - interval '1 day', $1, $1),
      ('at-cutoff', $1, NULL, NULL),
      ('recent', $1::timestamp + interval '1 day', $1, $1)`,
    [getRetentionCutoffDate(90).toISOString()]
  );
  const ids = async () =>
    (
      await client.query<{ id: string }>(
        'SELECT id FROM notification_subscriptions ORDER BY id'
      )
    ).rows.map(row => row.id);
  const preview = await runDataRetentionCleanup({
    retentionDays: 90,
    dryRun: true,
  });
  expect(preview.notificationSubscriptionsDeleted).toBe(2);
  expect(await ids()).toHaveLength(5);
  const result = await runDataRetentionCleanup({ retentionDays: 90 });
  expect(result.notificationSubscriptionsDeleted).toBe(2);
  expect(await ids()).toEqual(['active', 'at-cutoff', 'recent']);
});
