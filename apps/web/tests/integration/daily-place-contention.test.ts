import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
 * Several artists arriving at once for the last place of the day, on separate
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
}));
vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: (
    run: (tx: unknown) => Promise<unknown>,
    options: { isolationLevel: 'serializable' }
  ) => h.db.transaction(tx => run(tx), options),
}));
vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn().mockResolvedValue(undefined),
  captureWarning: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/auth/proxy-state', () => ({
  invalidateProxyUserStateCache: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/notifications/providers/slack', () => ({
  notifySlackWaitlist: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/waitlist/admission-evidence.server', () => ({
  holdStaleGoldenPathAdmission: async (decision: unknown) => decision,
}));

import { submitWaitlistAccessRequest } from '@/lib/waitlist/access-request';

const certification = process.env.DB_CERTIFICATION === 'true';
const url =
  process.env.DAILY_PLACE_TEST_DATABASE_URL ??
  (certification ? process.env.DATABASE_URL : undefined);
if (certification && !url) throw new Error('Certification database required');

const TABLES = [
  'users',
  'waitlist_entries',
  'waitlist_settings',
  'waitlist_audit_logs',
  'ingestion_jobs',
  'feedback_items',
  'creator_profiles',
];
const DAILY_LIMIT = 10;

describe.skipIf(!url)('the last place of the day', () => {
  const schema = `daily_place_${randomUUID().replaceAll('-', '')}`;
  let client: ReturnType<typeof postgres>;

  beforeAll(async () => {
    const target = new URL(url ?? '');
    const loopback =
      target.hostname === '127.0.0.1' && target.pathname === '/jov17805_places';
    if (!loopback) {
      target.hostname = target.hostname.replace(
        /^(ep-[a-z0-9-]+?)-pooler\./,
        '$1.'
      );
      target.searchParams.delete('channel_binding');
      if (
        !certification ||
        !/^ep-[a-z0-9-]+\..*\.neon\.tech$/i.test(target.hostname) ||
        target.hostname.includes('-pooler.')
      ) {
        throw new Error(
          'Disposable local or isolated Neon certification database required'
        );
      }
    }
    const ssl = loopback ? {} : { ssl: 'require' as const };
    const setup = postgres(target.toString(), {
      max: 1,
      onnotice: () => {},
      ...ssl,
    });
    try {
      if (loopback) {
        await setup.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
        const journal = JSON.parse(
          readFileSync('drizzle/migrations/meta/_journal.json', 'utf8')
        ) as { entries: { tag: string }[] };
        for (const { tag } of journal.entries) {
          await setup.unsafe(
            readFileSync(`drizzle/migrations/${tag}.sql`, 'utf8').replaceAll(
              '--> statement-breakpoint',
              ''
            )
          );
        }
      }
      await setup`CREATE SCHEMA ${setup(schema)}`;
      for (const table of TABLES) {
        await setup`CREATE TABLE ${setup(schema)}.${setup(table)} (LIKE public.${setup(table)} INCLUDING ALL)`;
      }
    } finally {
      await setup.end();
    }
    client = postgres(fixtureSchemaUrl(target.toString(), schema), {
      max: 12,
      onnotice: () => {},
      ...ssl,
    });
    h.db = drizzle(client);
  }, 180_000);

  afterAll(async () => {
    if (!client) return;
    await client`DROP SCHEMA IF EXISTS ${client(schema)} CASCADE`;
    await client.end();
  });

  beforeEach(async () => {
    for (const table of TABLES) await client`TRUNCATE ${client(table)}`;
  });

  const setUsed = (used: number) =>
    client`INSERT INTO waitlist_settings (id, gate_enabled, auto_accept_enabled, auto_accept_after_days, auto_accept_daily_limit, auto_accepted_today, auto_accept_resets_at)
      VALUES (1, true, true, 1, ${DAILY_LIMIT}, ${used}, now() + interval '1 day')`;
  const used = async () =>
    (await client`SELECT auto_accepted_today AS n FROM waitlist_settings`)[0]
      ?.n;

  async function arrive(email: string, isOwnAccount = false) {
    const [user] =
      await client`INSERT INTO users (email, user_status) VALUES (${email}, 'waitlist_pending') RETURNING id`;
    return () =>
      submitWaitlistAccessRequest({
        appUserId: user?.id,
        email,
        fullName: 'Test Artist',
        data: {
          primaryGoal: null,
          primarySocialUrl: 'https://open.spotify.com/artist/artist-1',
          spotifyUrl: 'https://open.spotify.com/artist/artist-1',
          spotifyArtistName: 'Test Artist',
          heardAbout: 'onboarding_chat',
          selectedPlan: null,
        },
        goldenPathAdmission: { admit: true, reason: 'admit_resolved_artist' },
        isOwnAccount,
      });
  }

  it('goes to exactly one of five artists arriving together', async () => {
    await setUsed(DAILY_LIMIT - 1);
    const arrivals = await Promise.all(
      [1, 2, 3, 4, 5].map(n => arrive(`artist-${n}@example.test`))
    );

    const results = await Promise.allSettled(arrivals.map(submit => submit()));

    expect(results.filter(r => r.status === 'rejected')).toEqual([]);
    const statuses = results.map(r =>
      r.status === 'fulfilled' ? r.value.status : 'failed'
    );
    expect(statuses.sort()).toEqual([
      'approved',
      'waitlisted',
      'waitlisted',
      'waitlisted',
      'waitlisted',
    ]);
    expect(await used()).toBe(DAILY_LIMIT);
    const holds = await client`SELECT metadata->>'goldenPathHold' AS hold
      FROM waitlist_audit_logs WHERE to_status = 'waitlisted'`;
    expect(holds.map(row => row.hold)).toEqual(
      Array(4).fill('hold_capacity_full')
    );
  });

  it('still goes to an artist when our own accounts arrive with them', async () => {
    await setUsed(DAILY_LIMIT - 1);
    const arrivals = await Promise.all([
      arrive('one@jov.ie', true),
      arrive('artist@example.test'),
      arrive('two@jov.ie', true),
    ]);

    const results = await Promise.all(arrivals.map(submit => submit()));

    expect(results.map(result => result.status)).toEqual([
      'approved',
      'approved',
      'approved',
    ]);
    expect(await used()).toBe(DAILY_LIMIT);
  });
});
