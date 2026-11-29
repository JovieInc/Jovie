import { sql as drizzleSql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Time-boxed grants on Jovie's fixed production test fixtures (Tim,
 * 2026-11-28, B13: let agents seed three test accounts on production,
 * time-boxed, with no lasting admin).
 *
 * A grant is the tag on one seeded thing: an admin role, a merch plan, a
 * seeded release or a seeded chat. The grant service
 * (`lib/accounts/test-account-grants.ts`) is the only writer, and it only
 * writes to the exact fixture addresses in its spec. Each grant records who
 * asked (agent + run) and when it ends. Rights lapse on their own at read
 * time (admin through `users.admin_expires_at`, the plan through the trial
 * end), and the scheduled cleanup job removes the seeded rows and clears
 * the role once the grant has ended.
 *
 * Timestamps are `timestamp` (no time zone), like `users.trial_ends_at`.
 */
export const TEST_ACCOUNT_GRANT_KINDS = [
  'admin',
  'merch_plan',
  'seed_release',
  'seed_chat',
] as const;
export type TestAccountGrantKind = (typeof TEST_ACCOUNT_GRANT_KINDS)[number];

export const testAccountGrants = pgTable(
  'test_account_grants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind', { enum: TEST_ACCOUNT_GRANT_KINDS }).notNull(),
    /** Exact fixture address the grant applies to. */
    email: text('email').notNull(),
    /** Agent that asked for the grant. */
    owner: text('owner').notNull(),
    /** Run that owns it (CI run id, thread id). */
    runId: text('run_id').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    /** Set when the cleanup job (or an early release) ended the grant. */
    revokedAt: timestamp('revoked_at'),
  },
  table => ({
    oneOpenPerKind: uniqueIndex('test_account_grants_open_unique')
      .on(table.kind, table.email)
      .where(drizzleSql`revoked_at IS NULL`),
    openExpiryIdx: index('test_account_grants_open_expiry_idx')
      .on(table.expiresAt)
      .where(drizzleSql`revoked_at IS NULL`),
    expiryAfterCreate: check(
      'test_account_grants_expiry_check',
      drizzleSql`${table.expiresAt} >= ${table.createdAt}`
    ),
  })
);

export type TestAccountGrantRow = typeof testAccountGrants.$inferSelect;
