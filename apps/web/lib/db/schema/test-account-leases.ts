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
 * Agent test-account leases (Tim, 2026-11-28: deletion of production test
 * accounts must be deterministic, and no agent may change production data
 * directly).
 *
 * A lease is the tag on an agent test account. The lease service
 * (`lib/accounts/test-account-lease.server.ts`) is the only writer: it mints
 * a fresh address itself (never one the caller supplies), records who owns
 * it (agent + run), why, and when it expires. The agent then signs up with
 * that address through the normal email-code flow.
 *
 * The cleanup job deletes an account only through its lease: the lease must
 * have expired, and the account must have been created after the lease, so
 * a lease can never reach an account that existed before it. Releasing a
 * lease only moves its expiry to now; the deletion itself is always the
 * cleanup job's.
 *
 * Timestamps are `timestamp` (no time zone) to compare exactly with
 * `users.created_at`, which is the same type.
 */
export const TEST_ACCOUNT_LEASE_PURPOSES = ['walk', 'seed'] as const;
export type TestAccountLeasePurpose =
  (typeof TEST_ACCOUNT_LEASE_PURPOSES)[number];

export const testAccountLeases = pgTable(
  'test_account_leases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Normalized address the service minted for this lease. */
    email: text('email').notNull(),
    /** Agent that asked for the account (e.g. `golden-path`, `lola`). */
    owner: text('owner').notNull(),
    /** Run that owns it (CI run id, thread id). */
    runId: text('run_id').notNull(),
    purpose: text('purpose', { enum: TEST_ACCOUNT_LEASE_PURPOSES }).notNull(),
    /** sha256 of the release token handed only to the creator. */
    releaseTokenHash: text('release_token_hash').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    /** Set when the owner released the lease early. */
    releasedAt: timestamp('released_at'),
    /** Set by the cleanup job when it removed the account (or closed an unused lease). */
    closedAt: timestamp('closed_at'),
    /** `removed` (account deleted) or `unused` (no account was ever made), written by the cleanup job. */
    closedReason: text('closed_reason'),
  },
  table => ({
    emailUnique: uniqueIndex('test_account_leases_email_unique').on(
      table.email
    ),
    openExpiryIdx: index('test_account_leases_open_expiry_idx')
      .on(table.expiresAt)
      .where(drizzleSql`closed_at IS NULL`),
    expiryAfterCreate: check(
      'test_account_leases_expiry_check',
      drizzleSql`${table.expiresAt} >= ${table.createdAt}`
    ),
  })
);

export type TestAccountLeaseRow = typeof testAccountLeases.$inferSelect;
