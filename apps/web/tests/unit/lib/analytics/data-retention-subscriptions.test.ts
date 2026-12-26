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
afterAll(() => {
  vi.useRealTimers();
  return client.close();
});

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
  vi.setSystemTime(new Date('2026-01-01T12:00:00Z'));
  await client.exec(`CREATE TABLE notification_subscriptions (
    id text PRIMARY KEY, creator_profile_id text DEFAULT 'artist',
    channel text DEFAULT 'email', email text, created_at timestamp DEFAULT '2020-01-01',
    confirmed_at timestamp, unsubscribed_at timestamp, sms_consent_at timestamp,
    confirmation_token text, confirmation_sent_at timestamp, email_otp_hash text,
    email_otp_last_sent_at timestamp, email_otp_expires_at timestamp,
    artist_email_opt_in_at timestamp, artist_email_opt_out_at timestamp
  )`);
  await client.query(
    `INSERT INTO notification_subscriptions
       (id, created_at, confirmed_at, unsubscribed_at, confirmation_token, confirmation_sent_at) VALUES
      ('active', $1::timestamp - interval '1 day', $1, NULL, NULL, NULL),
      ('pending', $1::timestamp - interval '1 day', NULL, NULL, 'key', $1::timestamp - interval '1 day'),
      ('unsubscribed', '2020-01-01', '2021-01-01', $1::timestamp - interval '1 day', NULL, NULL),
      ('at-cutoff', $1, NULL, NULL, 'key', '2021-01-01'),
      ('recent', $1::timestamp + interval '1 day', $1, $1, NULL, NULL),
      ('just-revoked', '2020-01-01', '2021-01-01', $1, NULL, NULL),
      ('resent', '2020-01-01', NULL, NULL, 'key', $1::timestamp + interval '90 days')`,
    [getRetentionCutoffDate(90).toISOString()]
  );
  await client.exec(`
    INSERT INTO notification_subscriptions (id, channel, confirmed_at, sms_consent_at, unsubscribed_at) VALUES
      ('legacy', 'email', NULL, NULL, NULL),
      ('sms', 'sms', '2021-01-01', '2021-01-01', NULL),
      ('sms-ledger', 'sms', NULL, '2021-01-01', NULL),
      ('sms-stop', 'sms', '2021-01-01', '2021-01-01', '2022-01-01'),
      ('sms-rejoined', 'sms', '2021-01-01', NULL, NULL),
      ('reactivated', 'email', '2023-01-01', NULL, '2022-01-01'),
      ('recent-unsubscribe', 'email', '2021-01-01', NULL, '2025-12-31');
    INSERT INTO notification_subscriptions (id, confirmation_token, confirmation_sent_at, confirmed_at, artist_email_opt_in_at, artist_email_opt_out_at) VALUES
      ('confirmed-link', 'key', '2021-01-01', '2021-01-02', NULL, NULL),
      ('legacy-key', 'key', NULL, NULL, NULL, NULL),
      ('artist-consent', 'key', '2021-01-01', NULL, '2021-01-02', NULL),
      ('artist-rejoined', 'key', '2021-01-01', NULL, '2023-01-01', '2022-01-01');
    INSERT INTO notification_subscriptions (id, email_otp_hash, email_otp_last_sent_at, email_otp_expires_at, confirmation_sent_at) VALUES
      ('expired-otp', 'hash', '2021-01-01', '2021-01-02', NULL),
      ('resent-otp', 'hash', '2025-12-31', '2026-01-01', '2021-01-01'),
      ('live-otp', 'hash', '2021-01-01', '2026-01-02', NULL);
    INSERT INTO notification_subscriptions (id, email, confirmed_at, artist_email_opt_in_at, unsubscribed_at) VALUES
      ('duplicate', 'fan@example.invalid', '2021-01-01', '2021-01-01', NULL),
      ('revocation', ' FAN@example.invalid ', NULL, NULL, '2022-01-01');
  `);
  const ids = async () =>
    (
      await client.query<{ id: string }>(
        'SELECT id FROM notification_subscriptions ORDER BY id'
      )
    ).rows.map(row => row.id);
  const before = await ids();
  const preview = await runDataRetentionCleanup({
    retentionDays: 90,
    dryRun: true,
  });
  expect(preview.notificationSubscriptionsDeleted).toBe(3);
  expect(await ids()).toEqual(before);
  const result = await runDataRetentionCleanup({ retentionDays: 90 });
  expect(result.notificationSubscriptionsDeleted).toBe(3);
  const remaining = new Set(await ids());
  expect(before.filter(id => !remaining.has(id))).toEqual([
    'expired-otp',
    'pending',
    'unsubscribed',
  ]);
});
