import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { fixtureSchemaUrl } from './fixtures/fixture-schema-url';

/**
 * Two runs asking for a canary inbox address at the same moment, on separate
 * real Postgres connections: PGlite has one connection, so it cannot race.
 */
const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<
    typeof import('drizzle-orm/postgres-js').drizzle
  >,
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  get db() {
    return h.db;
  },
  applyRlsTransactionUser: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn().mockResolvedValue(undefined),
  captureWarning: vi.fn().mockResolvedValue(undefined),
}));

import { inboxLeasePool } from '@/lib/accounts/inbox-lease-pool';
import { createTestAccountLease } from '@/lib/accounts/test-account-lease';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';

const DIRECT_NEON_HOST = /^ep-[a-z0-9-]+\..*\.neon\.tech$/i;
const TABLES = [
  'test_account_leases',
  'users',
  'ba_users',
  'waitlist_entries',
  'email_suppressions',
];
const inboxMailboxBase =
  'signup+jovie-prod-waitlist-canary@canary.example.test';
const pool = inboxLeasePool(inboxMailboxBase);

function resolveTarget(env: Record<string, string | undefined>) {
  const local = env.INBOX_LEASE_TEST_DATABASE_URL?.trim();
  if (local) {
    const parsed = new URL(local);
    if (
      parsed.hostname !== '127.0.0.1' ||
      parsed.pathname !== '/jov17790_leases'
    ) {
      throw new Error('Only the dedicated loopback lease fixture is allowed');
    }
    return { url: parsed.toString(), ssl: {} };
  }
  if (env.DB_CERTIFICATION !== 'true') return null;
  if (!env.DATABASE_URL)
    throw new Error('Isolated certification requires DATABASE_URL');
  const parsed = new URL(env.DATABASE_URL);
  parsed.hostname = parsed.hostname.replace(
    /^(ep-[a-z0-9-]+?)-pooler\./,
    '$1.'
  );
  parsed.searchParams.delete('channel_binding');
  if (
    !DIRECT_NEON_HOST.test(parsed.hostname) ||
    parsed.hostname.includes('-pooler.')
  ) {
    throw new Error('Isolated certification requires a direct Neon endpoint');
  }
  return { url: parsed.toString(), ssl: { ssl: 'require' as const } };
}

const target = resolveTarget(process.env);

/** Holds every caller until all of them have an open transaction snapshot. */
function startTogether(callers: number) {
  let waiting = callers;
  let open!: () => void;
  const gate = new Promise<void>(resolve => {
    open = resolve;
  });
  return async () => {
    waiting -= 1;
    if (waiting === 0) open();
    await gate;
  };
}

describe.skipIf(!target)('simultaneous canary inbox leases', () => {
  const schema = `inbox_lease_${randomUUID().replaceAll('-', '')}`;
  let client: ReturnType<typeof postgres>;

  beforeAll(async () => {
    if (!target) return;
    const setup = postgres(target.url, {
      max: 1,
      onnotice: () => {},
      ...target.ssl,
    });
    try {
      await setup`CREATE SCHEMA ${setup(schema)}`;
      for (const table of TABLES) {
        await setup`CREATE TABLE ${setup(schema)}.${setup(table)} (LIKE public.${setup(table)} INCLUDING ALL)`;
      }
    } finally {
      await setup.end();
    }
    client = postgres(fixtureSchemaUrl(target.url, schema), {
      max: 8,
      onnotice: () => {},
      ...target.ssl,
    });
    h.db = drizzle(client);
  }, 60_000);

  afterAll(async () => {
    if (!client) return;
    await client`DROP SCHEMA IF EXISTS ${client(schema)} CASCADE`;
    await client.end();
  });

  beforeEach(async () => {
    for (const table of TABLES) await client`TRUNCATE ${client(table)}`;
  });

  /** The lease route's own transaction options, with all callers overlapping. */
  function leaseTogether(callers: number) {
    const ready = startTogether(callers);
    return Promise.allSettled(
      Array.from({ length: callers }, (_, index) =>
        runAtomicDbOperation(
          async tx => {
            await ready();
            return createTestAccountLease(tx, {
              owner: 'prodcert',
              runId: `race-${index}`,
              ttlHours: 1,
              inboxMailboxBase,
            });
          },
          { actorId: 'jovie-test-account-lease', system: true, retry: 'never' }
        )
      )
    );
  }

  const leasedEmails = (results: Awaited<ReturnType<typeof leaseTogether>>) =>
    results.flatMap(result =>
      result.status === 'fulfilled' && result.value.ok
        ? [result.value.email]
        : []
    );

  const openEmails = async () =>
    (
      await client`SELECT email FROM test_account_leases WHERE closed_at IS NULL`
    ).map(row => row.email);

  async function expectNoSharedAddress(callers: number) {
    const results = await leaseTogether(callers);
    const leased = leasedEmails(results);
    expect(leased.length).toBeGreaterThan(0);
    expect(new Set(leased).size).toBe(leased.length);
    expect(leased.every(email => pool.includes(email))).toBe(true);
    expect((await openEmails()).sort()).toEqual([...leased].sort());
    for (const result of results) {
      if (result.status === 'rejected') {
        expect(result.reason).toMatchObject({ cause: { code: '40001' } });
      }
    }
  }

  it.each([2, 5])(
    'never gives %i callers the same new address',
    async callers => {
      await expectNoSharedAddress(callers);
    }
  );

  it.each([2, 5])(
    'never gives %i callers the same reused address',
    async callers => {
      for (const email of pool) {
        await client`INSERT INTO test_account_leases
          (email, owner, run_id, purpose, release_token_hash, created_at, expires_at, closed_at, closed_reason)
          VALUES (${email}, 'prodcert', 'earlier', 'walk', 'old', now() - interval '3 hours', now() - interval '2 hours', now() - interval '1 hour', 'removed')`;
      }
      await expectNoSharedAddress(callers);
    }
  );

  it('gives a refused caller the other address on its next run', async () => {
    await leaseTogether(2);
    while ((await openEmails()).length < pool.length) {
      expect(leasedEmails(await leaseTogether(1))).toHaveLength(1);
    }
    expect((await openEmails()).sort()).toEqual([...pool].sort());
    const [refused] = await leaseTogether(1);
    expect(refused).toMatchObject({
      status: 'fulfilled',
      value: { ok: false, reason: 'no_free_inbox_address' },
    });
  });
});
