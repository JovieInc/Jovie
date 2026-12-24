import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import {
  type DogfoodTmpCleanupDb,
  runDogfoodTmpCleanup,
} from '@/lib/accounts/dogfood-tmp-cleanup';
import { createTestAccountLease } from '@/lib/accounts/test-account-lease';
import { users } from '@/lib/db/schema/auth';
import { baUsers } from '@/lib/db/schema/better-auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';

/**
 * PGlite with the production migrations, emptied before each test, for the
 * test-account lease and cleanup proof tests. Importing it registers the hooks.
 */

export let client: PGlite;
export let database: ReturnType<typeof drizzle>;

beforeAll(async () => {
  client = new PGlite();
  const dir = path.join(process.cwd(), 'drizzle', 'migrations');
  const journal = JSON.parse(
    readFileSync(path.join(dir, 'meta', '_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries) {
    await client.exec(
      readFileSync(path.join(dir, `${tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  }
  database = drizzle(client);
}, 120_000);

afterAll(async () => client?.close());

beforeEach(async () => {
  await client.exec(
    'TRUNCATE test_account_leases, ba_sessions, ba_accounts, ba_users, creator_profiles, users, waitlist_entries, email_suppressions CASCADE'
  );
});

export const HOUR_MS = 60 * 60 * 1000;
export const t0 = new Date('2026-11-20T12:00:00Z');
export const hoursAfter = (hours: number) =>
  new Date(t0.getTime() + hours * HOUR_MS);

export const cleanupDb: () => DogfoodTmpCleanupDb = () => ({
  atomic: fn => database.transaction(tx => fn(tx as never)),
});

export const sweep = (now: Date, extra: { inventory?: boolean } = {}) =>
  runDogfoodTmpCleanup(cleanupDb(), {
    apply: true,
    family: 'leased',
    now,
    ...extra,
  });

let seq = 0;
export async function seedAccount(
  email: string,
  options: {
    createdAt: Date;
    accountClass?: 'internal' | 'test' | null;
    subscriptionId?: string;
  }
) {
  seq += 1;
  const baId = `ba-lease-${seq}`;
  await database.insert(baUsers).values({
    id: baId,
    name: 'Walk',
    email: `${seq}-${email}`,
    emailVerified: true,
  });
  const [user] = await database
    .insert(users)
    .values({
      clerkId: `ba:${baId}`,
      betterAuthUserId: baId,
      email,
      userStatus: 'active',
      accountClass:
        options.accountClass === undefined ? 'internal' : options.accountClass,
      stripeSubscriptionId: options.subscriptionId ?? null,
      createdAt: options.createdAt,
    } as never)
    .returning({ id: users.id });
  if (!user) throw new Error(`No user row was created for ${email}`);
  await database.insert(creatorProfiles).values({
    userId: user.id,
    creatorType: 'artist',
    username: `lease${seq}`,
    usernameNormalized: `lease${seq}`,
  } as never);
  return user.id;
}

export async function lease(ttlHours = 24) {
  const result = await createTestAccountLease(database as never, {
    owner: 'summer',
    runId: `run-${seq + 1}`,
    ttlHours,
    now: t0,
  });
  if (!result.ok) throw new Error(result.reason);
  return result;
}

export async function isGone(userId: string) {
  const row = await client.query<{ deleted_at: Date | null }>(
    'SELECT deleted_at FROM users WHERE id = $1',
    [userId]
  );
  const profiles = await client.query(
    'SELECT id FROM creator_profiles WHERE user_id = $1',
    [userId]
  );
  return row.rows[0]?.deleted_at != null && profiles.rows.length === 0;
}

export async function leaseRow(leaseId: string) {
  const rows = await client.query<{
    closed_at: Date | null;
    closed_reason: string | null;
    expires_at: Date;
    released_at: Date | null;
  }>(
    'SELECT closed_at, closed_reason, expires_at, released_at FROM test_account_leases WHERE id = $1',
    [leaseId]
  );
  const [row] = rows.rows;
  if (!row) throw new Error(`No lease row for ${leaseId}`);
  return row;
}
