// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { users } from '@/lib/db/schema/auth';
import { baUsers } from '@/lib/db/schema/better-auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { testAccountLeases } from '@/lib/db/schema/test-account-leases';
import {
  type DogfoodTmpCleanupDb,
  runDogfoodTmpCleanup,
} from './dogfood-tmp-cleanup';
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
    'TRUNCATE test_account_leases, ba_sessions, ba_accounts, ba_users, creator_profiles, users CASCADE'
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

afterEach(() => {
  vi.unstubAllEnvs();
});

it('rejects a non-company receiving domain', async () => {
  vi.stubEnv('INBOX_DELIVERY_DOMAIN', 'example.org');
  const result = await createTestAccountLease(database as never, {
    owner: 'inbox-delivery',
    runId: 'invalid-domain',
    inbox: true,
    ttlHours: 2,
    now: t0,
  });
  expect(result.ok).toBe(false);
});

it.each(['inbound.jov.ie', 'notify.jov.ie'])(
  'leases a fresh company inbox on %s, then removes only expired accounts after switching',
  async domain => {
    vi.stubEnv('INBOX_DELIVERY_DOMAIN', domain);
    const mint = async () => {
      const result = await createTestAccountLease(database as never, {
        owner: 'inbox-delivery',
        runId: 'inbox-run',
        inbox: true,
        ttlHours: 2,
        now: t0,
      });
      if (!result.ok) throw new Error('lease unavailable');
      return result.email;
    };
    const email = await mint();
    expect(email.endsWith('@' + domain) && email !== (await mint())).toBe(true);
    vi.unstubAllEnvs();
    const id = await seedAccount(email, { createdAt: hoursAfter(1) });
    await sweep(hoursAfter(1));
    expect(await isGone(id)).toBe(false);
    await sweep(hoursAfter(3));
    expect(await isGone(id)).toBe(true);
  }
);
