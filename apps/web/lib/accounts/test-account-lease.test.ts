// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  buildClaimVerificationRequest,
  withClaimVerification,
} from '@/lib/claim/claim-verification';
import { users } from '@/lib/db/schema/auth';
import { baUsers } from '@/lib/db/schema/better-auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { emailSuppressions } from '@/lib/db/schema/suppression';
import { testAccountLeases } from '@/lib/db/schema/test-account-leases';
import { waitlistEntries } from '@/lib/db/schema/waitlist';
import { hashEmail } from '@/lib/notifications/suppression';
import { insertSignupWaitlistEntry } from '@/lib/waitlist/signup-entry';
import {
  type DogfoodTmpCleanupDb,
  runDogfoodTmpCleanup,
} from './dogfood-tmp-cleanup';
import { inboxLeasePool } from './inbox-lease-pool';
import type { LeasedClaimCard } from './leased-claim-cards';
import {
  createTestAccountLease,
  hashReleaseToken,
  releaseTestAccountLease,
  TEST_ACCOUNT_LEASE_MAX_OPEN,
} from './test-account-lease';

/**
 * Proof tests for Tim's rule (2026-11-28): agents never delete production
 * data. Only the tested cleanup job deletes, and only accounts that a lease
 * made and whose lease has expired. Real PostgreSQL with the production
 * migrations; no production database.
 */

let client: PGlite;
let database: ReturnType<typeof drizzle>;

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

const HOUR_MS = 60 * 60 * 1000;
const t0 = new Date('2026-11-20T12:00:00Z');
const hoursAfter = (hours: number) => new Date(t0.getTime() + hours * HOUR_MS);

const cleanupDb: () => DogfoodTmpCleanupDb = () => ({
  atomic: fn => database.transaction(tx => fn(tx as never)),
});

const sweep = (now: Date, extra: { inventory?: boolean } = {}) =>
  runDogfoodTmpCleanup(cleanupDb(), {
    apply: true,
    family: 'leased',
    now,
    ...extra,
  });

let seq = 0;
async function seedAccount(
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
  await database.insert(creatorProfiles).values({
    userId: user!.id,
    creatorType: 'artist',
    username: `lease${seq}`,
    usernameNormalized: `lease${seq}`,
  } as never);
  return user!.id;
}

async function lease(ttlHours = 24) {
  const result = await createTestAccountLease(database as never, {
    owner: 'summer',
    runId: `run-${seq + 1}`,
    ttlHours,
    now: t0,
  });
  if (!result.ok) throw new Error(result.reason);
  return result;
}

async function isGone(userId: string) {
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

async function leaseRow(leaseId: string) {
  const rows = await client.query<{
    closed_at: Date | null;
    closed_reason: string | null;
    expires_at: Date;
    released_at: Date | null;
  }>(
    'SELECT closed_at, closed_reason, expires_at, released_at FROM test_account_leases WHERE id = $1',
    [leaseId]
  );
  return rows.rows[0]!;
}

describe('createTestAccountLease', () => {
  it('mints its own prodcert address and stores only the token hash', async () => {
    const result = await lease();
    expect(result.email).toMatch(
      /^browse-ready\+synthetic-prodcert-l[0-9a-f]{20}@jov\.ie$/u
    );
    expect(result.expiresAt).toBe(hoursAfter(24).toISOString());
    const [row] = await database
      .select()
      .from(testAccountLeases)
      .where(undefined);
    expect(row!.owner).toBe('summer');
    expect(row!.releaseTokenHash).toBe(hashReleaseToken(result.releaseToken));
    expect(JSON.stringify(row)).not.toContain(result.releaseToken);
  });

  it('rejects bad input and a ttl past seven days', async () => {
    const bad = [
      { owner: 'Summer!', runId: 'r' },
      { owner: 'summer', runId: 'has space' },
      { owner: 'summer', runId: 'r', ttlHours: 0 },
      { owner: 'summer', runId: 'r', ttlHours: 169 },
      { owner: 'summer', runId: 'r', purpose: 'delete' as never },
    ];
    for (const input of bad) {
      expect(await createTestAccountLease(database as never, input)).toEqual({
        ok: false,
        reason: 'invalid_input',
      });
    }
  });

  it('caps open leases so a runaway loop cannot mint accounts without end', async () => {
    const rows = Array.from(
      { length: TEST_ACCOUNT_LEASE_MAX_OPEN },
      (_, i) => ({
        email: `cap-${i}@example.test`,
        owner: 'summer',
        runId: `r${i}`,
        purpose: 'walk' as const,
        releaseTokenHash: 'x',
        createdAt: t0,
        expiresAt: hoursAfter(1),
      })
    );
    await database.insert(testAccountLeases).values(rows);
    expect(
      await createTestAccountLease(database as never, {
        owner: 'summer',
        runId: 'one-more',
        now: t0,
      })
    ).toEqual({ ok: false, reason: 'too_many_open_leases' });
  });
});

describe('releaseTestAccountLease', () => {
  it('moves the expiry to now with the right token, and deletes nothing', async () => {
    const leased = await lease(24);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(1),
    });
    const released = await releaseTestAccountLease(database as never, {
      leaseId: leased.leaseId,
      releaseToken: leased.releaseToken,
      now: hoursAfter(2),
    });
    expect(released).toEqual({
      ok: true,
      leaseId: leased.leaseId,
      expiresAt: hoursAfter(2).toISOString(),
    });
    expect(await isGone(userId)).toBe(false);
    const row = await leaseRow(leased.leaseId);
    expect(row.released_at).not.toBeNull();
    expect(row.closed_at).toBeNull();
  });

  it('is not_found for a wrong token, an unknown id, or a second release', async () => {
    const leased = await lease(24);
    const other = await lease(24);
    const wrong = await releaseTestAccountLease(database as never, {
      leaseId: leased.leaseId,
      releaseToken: other.releaseToken,
      now: hoursAfter(1),
    });
    expect(wrong).toEqual({ ok: false, reason: 'not_found' });
    expect((await leaseRow(leased.leaseId)).released_at).toBeNull();
    expect(
      await releaseTestAccountLease(database as never, {
        leaseId: '00000000-0000-4000-8000-000000000000',
        releaseToken: leased.releaseToken,
      })
    ).toEqual({ ok: false, reason: 'not_found' });
    await releaseTestAccountLease(database as never, {
      leaseId: leased.leaseId,
      releaseToken: leased.releaseToken,
      now: hoursAfter(1),
    });
    expect(
      await releaseTestAccountLease(database as never, {
        leaseId: leased.leaseId,
        releaseToken: leased.releaseToken,
        now: hoursAfter(2),
      })
    ).toEqual({ ok: false, reason: 'not_found' });
  });
});

describe('the leased cleanup job (proof tests)', () => {
  it('removes a leased account once its lease expires, and closes the lease', async () => {
    const leased = await lease(24);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(1),
    });
    const report = await sweep(hoursAfter(25));
    expect(report).toMatchObject({ matched: 1, removed: 1, leasesClosed: 1 });
    expect(await isGone(userId)).toBe(true);
    expect(await leaseRow(leased.leaseId)).toMatchObject({
      closed_reason: 'removed',
    });
  });

  it('removes a released account on the next run', async () => {
    const leased = await lease(24);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(1),
    });
    await releaseTestAccountLease(database as never, {
      leaseId: leased.leaseId,
      releaseToken: leased.releaseToken,
      now: hoursAfter(2),
    });
    expect((await sweep(hoursAfter(3))).removed).toBe(1);
    expect(await isGone(userId)).toBe(true);
  });

  it('never removes an account whose lease has not expired', async () => {
    const leased = await lease(24);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(1),
    });
    const report = await sweep(hoursAfter(23));
    expect(report).toMatchObject({ matched: 0, removed: 0 });
    expect(await isGone(userId)).toBe(false);
    expect((await leaseRow(leased.leaseId)).closed_at).toBeNull();
  });

  it('never removes an untagged test account (prodcert address, no lease)', async () => {
    const userId = await seedAccount(
      'browse-ready+synthetic-prodcert-untagged1@jov.ie',
      { createdAt: hoursAfter(-24 * 30) }
    );
    const report = await sweep(hoursAfter(24 * 30));
    expect(report).toMatchObject({ candidates: 0, removed: 0 });
    expect(await isGone(userId)).toBe(false);
  });

  it('never removes a real customer account, even with a forged lease row for its address', async () => {
    const customer = 'fan@example.com';
    const userId = await seedAccount(customer, {
      createdAt: hoursAfter(1),
      accountClass: null,
    });
    await database.insert(testAccountLeases).values({
      email: customer,
      owner: 'summer',
      runId: 'forged',
      purpose: 'walk',
      releaseTokenHash: 'x',
      createdAt: t0,
      expiresAt: hoursAfter(2),
    });
    const report = await sweep(hoursAfter(48));
    expect(report).toMatchObject({ candidates: 0, removed: 0 });
    expect(await isGone(userId)).toBe(false);
  });

  it('never removes a customer whose address looks like a test address but carries no class', async () => {
    const leased = await lease(1);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(0.5),
      accountClass: null,
    });
    expect((await sweep(hoursAfter(2))).removed).toBe(0);
    expect(await isGone(userId)).toBe(false);
  });

  it('never removes an account that existed before its lease', async () => {
    const leased = await lease(1);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(-1),
    });
    expect((await sweep(hoursAfter(2))).removed).toBe(0);
    expect(await isGone(userId)).toBe(false);
  });

  it('skips a leased account with a subscription and keeps its lease open', async () => {
    const leased = await lease(1);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(0.5),
      subscriptionId: 'sub_live_1',
    });
    const report = await sweep(hoursAfter(2));
    expect(report).toMatchObject({ skippedBilling: 1, removed: 0 });
    expect(await isGone(userId)).toBe(false);
    expect((await leaseRow(leased.leaseId)).closed_at).toBeNull();
  });

  it('closes an expired lease that never became an account as unused', async () => {
    const leased = await lease(1);
    // An unrelated live account must not make the lease look used.
    await seedAccount('someone@example.com', {
      createdAt: hoursAfter(-5),
      accountClass: null,
    });
    const report = await sweep(hoursAfter(2));
    expect(report).toMatchObject({ removed: 0, leasesClosed: 1 });
    expect(await leaseRow(leased.leaseId)).toMatchObject({
      closed_reason: 'unused',
    });
  });

  it('dry run and inventory write nothing and name the rule', async () => {
    const leased = await lease(1);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(0.5),
    });
    const report = await runDogfoodTmpCleanup(cleanupDb(), {
      apply: false,
      family: 'leased',
      now: hoursAfter(2),
      inventory: true,
    });
    expect(report.mode).toBe('dry-run');
    expect(report.inventory).toEqual([
      {
        ref: expect.stringMatching(/^run-l[0-9a-f]{20}$/u),
        createdAt: hoursAfter(0.5).toISOString(),
        rule: expect.stringContaining('lease'),
      },
    ]);
    expect(await isGone(userId)).toBe(false);
    expect((await leaseRow(leased.leaseId)).closed_at).toBeNull();
  });

  it('the legacy prodcert-run sweep never touches a leased account', async () => {
    const leased = await lease(24 * 7);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(1),
    });
    const report = await runDogfoodTmpCleanup(cleanupDb(), {
      apply: true,
      family: 'prodcert-run',
      now: hoursAfter(24 * 5),
    });
    expect(report.removed).toBe(0);
    expect(await isGone(userId)).toBe(false);
  });
});

describe('canary inbox addresses', () => {
  const inboxMailboxBase =
    'signup+jovie-prod-waitlist-canary@canary.example.test';
  const pool = inboxLeasePool(inboxMailboxBase);

  const leaseInbox = (now: Date, ttlHours = 1) =>
    createTestAccountLease(database as never, {
      owner: 'prodcert',
      runId: 'inbox-run',
      ttlHours,
      inboxMailboxBase,
      now,
    });

  async function leaseInboxOk(now: Date, ttlHours = 1) {
    const result = await leaseInbox(now, ttlHours);
    if (!result.ok) throw new Error(result.reason);
    return result;
  }

  const sweepInbox = (
    now: Date,
    closeClaimCard?: (card: LeasedClaimCard) => Promise<void>
  ) =>
    runDogfoodTmpCleanup(cleanupDb(), {
      apply: true,
      family: 'leased',
      now,
      inboxMailboxBase,
      closeClaimCard,
    });

  const waitlisted = async () =>
    (
      await database
        .select({ email: waitlistEntries.emailNormalized })
        .from(waitlistEntries)
    ).map(row => row.email);

  it('leases distinct addresses from the fixed pool, then refuses', async () => {
    expect(pool[0]).toBe('signup+synthetic-canary-pool001@canary.example.test');
    const leased = new Set<string>();
    for (const _ of pool) leased.add((await leaseInboxOk(t0)).email);
    expect([...leased].sort()).toEqual([...pool].sort());
    expect(await leaseInbox(t0)).toEqual({
      ok: false,
      reason: 'no_free_inbox_address',
    });
  });

  it('refuses a lease too short to outlast the delivery walk', async () => {
    expect(await leaseInbox(new Date(), 0.9)).toEqual({
      ok: false,
      reason: 'invalid_input',
    });
    expect((await leaseInbox(new Date(), 1)).ok).toBe(true);
  });

  it('refuses when no canary mailbox is configured', async () => {
    expect(
      await createTestAccountLease(database as never, {
        owner: 'prodcert',
        runId: 'inbox-run',
        inboxMailboxBase: '',
        now: t0,
      })
    ).toEqual({ ok: false, reason: 'no_free_inbox_address' });
  });

  it('removes the leased account, then the next run is a stranger again', async () => {
    const first = await leaseInboxOk(t0);
    const userId = await seedAccount(first.email, {
      createdAt: hoursAfter(0.5),
    });
    await insertSignupWaitlistEntry(database as never, first.email, t0);
    await insertSignupWaitlistEntry(database as never, 'fan@example.com', t0);

    expect((await leaseInboxOk(hoursAfter(0.6), 24)).email).toBe(pool[1]);
    expect(await sweepInbox(hoursAfter(2))).toMatchObject({
      removed: 1,
      leasesClosed: 1,
      sample: ['pool001'],
    });
    expect(await isGone(userId)).toBe(true);
    expect(await waitlisted()).toEqual(['fan@example.com']);

    const again = await leaseInboxOk(hoursAfter(3));
    expect(again.email).toBe(first.email);
    expect(again.leaseId).not.toBe(first.leaseId);
    expect(
      await releaseTestAccountLease(database as never, {
        leaseId: first.leaseId,
        releaseToken: first.releaseToken,
        now: hoursAfter(3.1),
      })
    ).toEqual({ ok: false, reason: 'not_found' });
    const second = await seedAccount(again.email, {
      createdAt: hoursAfter(3.2),
    });
    expect((await sweepInbox(hoursAfter(3.5))).removed).toBe(0);
    expect(await isGone(second)).toBe(false);
  });

  it.each([
    ['account', () => seedAccount(pool[0]!, { createdAt: t0 })],
    [
      'sign-in identity',
      () =>
        database.insert(baUsers).values({
          id: 'ba-leftover',
          name: 'Walk',
          email: pool[0]!,
          emailVerified: true,
        }),
    ],
    [
      'waitlist entry',
      () => insertSignupWaitlistEntry(database as never, pool[0]!, t0),
    ],
    [
      'bounce suppression',
      () =>
        database.insert(emailSuppressions).values({
          emailHash: hashEmail(pool[0]!),
          reason: 'hard_bounce',
          source: 'webhook',
        }),
    ],
  ])('never leases an address with a leftover %s', async (_, leave) => {
    await leave();
    expect((await leaseInboxOk(t0)).email).toBe(pool[1]);
  });

  it('refuses new leases while cleanup keeps failing, and recovers after it', async () => {
    for (const _ of pool) {
      const leased = await leaseInboxOk(t0);
      const userId = await seedAccount(leased.email, {
        createdAt: hoursAfter(0.5),
      });
      expect(await isGone(userId)).toBe(false);
    }
    await expect(
      runDogfoodTmpCleanup(
        {
          atomic: fn =>
            database.transaction(async tx => {
              await fn(tx as never);
              throw new Error('connection lost');
            }),
        },
        { apply: true, family: 'leased', now: hoursAfter(2), inboxMailboxBase }
      )
    ).rejects.toThrow('connection lost');
    expect(await leaseInbox(hoursAfter(3))).toEqual({
      ok: false,
      reason: 'no_free_inbox_address',
    });
    expect((await sweepInbox(hoursAfter(8))).removed).toBe(pool.length);
    expect((await leaseInbox(hoursAfter(9))).ok).toBe(true);
  });

  it('closes the claim card first and keeps the account when it does not close', async () => {
    const leased = await leaseInboxOk(t0);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(0.5),
    });
    await client.query(
      'update creator_profiles set settings = $2 where user_id = $1',
      [
        userId,
        JSON.stringify(
          withClaimVerification(
            {},
            buildClaimVerificationRequest({
              spotifyArtistId: '4gzpq5DPGxSnKTe4SA8HAU',
              artistName: 'Test Artist',
              reach: 1200,
              paid: false,
              proofOnly: true,
              now: hoursAfter(0.6),
            })
          )
        ),
      ]
    );
    expect(
      await sweepInbox(hoursAfter(2), async () => {
        throw new Error('store down');
      })
    ).toMatchObject({ removed: 0, skippedOpenClaimCard: 1 });
    expect(await isGone(userId)).toBe(false);

    const goneWhenClosed: boolean[] = [];
    expect(
      await sweepInbox(hoursAfter(3), async () => {
        goneWhenClosed.push(await isGone(userId));
      })
    ).toMatchObject({ removed: 1, skippedOpenClaimCard: 0 });
    expect(goneWhenClosed).toEqual([false]);
    expect(await isGone(userId)).toBe(true);
  });

  it('matches no canary address when the mailbox setting is missing', async () => {
    const leased = await leaseInboxOk(t0);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(0.5),
    });
    expect(await sweep(hoursAfter(2))).toMatchObject({
      candidates: 0,
      removed: 0,
      leasesClosed: 0,
    });
    expect(await isGone(userId)).toBe(false);
  });

  it('never removes anything on the mailbox domain outside the pool', async () => {
    const others = [
      'signup@canary.example.test',
      inboxMailboxBase,
      'signup+synthetic-canary-pool003@canary.example.test',
      'signup+synthetic-canary-pool001@example.test',
      'someone@example.test',
    ];
    const ids: string[] = [];
    for (const email of others) {
      ids.push(await seedAccount(email, { createdAt: hoursAfter(0.5) }));
      await insertSignupWaitlistEntry(database as never, email, t0);
      await database.insert(testAccountLeases).values({
        email,
        owner: 'summer',
        runId: 'forged',
        purpose: 'walk',
        releaseTokenHash: 'x',
        createdAt: t0,
        expiresAt: hoursAfter(1),
      });
    }
    expect(await sweepInbox(hoursAfter(48))).toMatchObject({
      candidates: 0,
      removed: 0,
    });
    for (const id of ids) expect(await isGone(id)).toBe(false);
    expect((await waitlisted()).sort()).toEqual([...others].sort());
  });

  it('keeps a pool account with no lease', async () => {
    const id = await seedAccount(pool[0]!, { createdAt: hoursAfter(-9) });
    expect((await sweepInbox(hoursAfter(48))).removed).toBe(0);
    expect(await isGone(id)).toBe(false);
  });

  it.each([
    ['unclassed', { createdAt: hoursAfter(0.5), accountClass: null }],
    ['older than the lease', { createdAt: hoursAfter(-1) }],
    ['paying', { createdAt: hoursAfter(0.5), subscriptionId: 'sub_live_2' }],
  ])('keeps a leased pool account that is %s', async (_, account) => {
    const leased = await leaseInboxOk(t0);
    const id = await seedAccount(leased.email, account);
    expect((await sweepInbox(hoursAfter(48))).removed).toBe(0);
    expect(await isGone(id)).toBe(false);
  });
});
