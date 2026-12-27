import { randomUUID } from 'node:crypto';
import { sql as drizzleSql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { getCreatorByUsername } from '@/app/[username]/[slug]/_lib/data';
import { getAudienceServerData } from '@/app/app/(shell)/dashboard/audience/audience-data';
import { createSchemaDb } from '@/lib/db/client/schema-db';
import type { DbType, TransactionType } from '@/lib/db/client/types';
import * as reads from '@/lib/db/optional-column-read';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { setupDatabaseBeforeAll } from '../setup-db';
import { connectNeonCertificationClient } from './fixtures/neon-certification-client';

setupDatabaseBeforeAll();

let database: DbType;
const userId = randomUUID();
const profileId = randomUUID();
const username = 'probe-test';

// Resolve probes against the same session-local tables as the actual selects.
const probe = vi.fn(async (table: string, column: string) => {
  const result = await database.execute(drizzleSql`
    SELECT EXISTS (SELECT FROM information_schema.columns
      WHERE table_schema = (SELECT nspname FROM pg_namespace WHERE oid = pg_my_temp_schema())
        AND table_name = ${table} AND column_name = ${column}) AS present`);
  return result.rows[0].present;
});

const session = vi.fn(
  (read: (tx: TransactionType, id: string) => Promise<unknown>) =>
    database.transaction(tx => read(tx, userId))
);

vi.mock('@/lib/db', () => ({
  get db() {
    return database;
  },
  doesColumnExist: (...args: [string, string]) => probe(...args),
  withRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: (read: Parameters<typeof session>[0]) => session(read),
}));
vi.mock('next/cache', () => ({ unstable_cache: (read: unknown) => read }));

async function fixture(count: number, test: () => Promise<void>) {
  if (!globalThis.db) throw new Error('Real database required');
  // A direct connection keeps temporary tables across independent transactions.
  const url = new URL(process.env.DATABASE_URL ?? '');
  url.hostname = url.hostname.replace(/-pooler\./, '.');
  const { client, close } = await connectNeonCertificationClient({
    url: url.toString(),
    mode: url.hostname === '127.0.0.1' ? 'loopback' : 'certification',
  });
  try {
    database = createSchemaDb(client);

    for (const name of ['users', 'creator_profiles', 'audience_members']) {
      const table = drizzleSql.identifier(name);
      await database.execute(
        drizzleSql`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS)`
      );
    }
    await database.insert(users).values({ id: userId, userStatus: 'active' });
    await database.insert(creatorProfiles).values({
      id: profileId,
      userId,
      username,
      usernameNormalized: username,
      creatorType: 'artist',
      isPublic: true,
      isClaimed: false,
      spotifyUrl: 'https://example.org/artist',
    });
    await database.execute(drizzleSql`INSERT INTO audience_members
      (creator_profile_id, display_name, last_seen_at, has_active_alerts, last_alert_confirmed_at)
      SELECT ${profileId}::uuid, CASE WHEN i%2=0 THEN i::text END,
        now() - (i/2) * interval '1 second', i%2=0, CASE WHEN i%2=0 THEN now() END
      FROM generate_series(1,${count}::int) i`);
    probe.mockClear();
    session.mockClear();
    await test();
  } finally {
    await close();
  }
}

const audience = () =>
  getAudienceServerData({
    userId,
    selectedProfileId: profileId,
    searchParams: { pageSize: '50' },
  });
const creator = () => getCreatorByUsername(username);

// Run the original probe-first route over the very same rows and projection.
async function probeFirst<T>(read: () => Promise<T>) {
  const spy = vi
    .spyOn(reads, 'readWithOptionalColumns')
    .mockImplementationOnce((_table, _columns, _read, fallback) => fallback());
  try {
    return await read();
  } finally {
    spy.mockRestore();
  }
}

describe('optional column reads', () => {
  it.each([0, 7, 20000])(
    'matches probe-first results for %i members without catalog queries',
    async count => {
      await fixture(count, async () => {
        const oldCreator = await probeFirst(creator);
        expect(probe).toHaveBeenCalledTimes(6);
        const oldPage = await probeFirst(audience);
        expect(probe).toHaveBeenCalledTimes(9);
        expect(oldCreator).toMatchObject({
          id: profileId,
          isClaimed: false,
          youtubeUrl: null,
        });
        expect(oldPage.rows).toHaveLength(Math.min(count, 50));
        expect(oldPage.hasMore).toBe(count > 50);
        probe.mockClear();
        expect(await creator()).toStrictEqual(oldCreator);
        expect(await audience()).toStrictEqual(oldPage);
        expect(probe).not.toHaveBeenCalled();
      });
    }
  );

  it('replays the entire audience session and restores creator defaults on older schemas', async () => {
    await fixture(7, async () => {
      await database.execute(
        drizzleSql`ALTER TABLE pg_temp.creator_profiles DROP COLUMN is_claimed`
      );
      await database.execute(
        drizzleSql`ALTER TABLE pg_temp.audience_members DROP COLUMN last_alert_confirmed_at`
      );
      const oldCreator = await probeFirst(creator);
      expect(probe).toHaveBeenCalledTimes(6);
      const oldPage = await probeFirst(audience);
      expect(oldCreator).toMatchObject({ id: profileId, isClaimed: true });
      expect(oldPage.rows).toHaveLength(7);
      probe.mockClear();
      session.mockClear();
      expect(await creator()).toStrictEqual(oldCreator);
      expect(await audience()).toStrictEqual(oldPage);
      expect(session).toHaveBeenCalledTimes(3); // failed read, new read, share gate
      expect(probe).toHaveBeenCalledTimes(9);
    });
  });

  it('does not probe for a required column or a different SQLSTATE', async () => {
    await fixture(1, async () => {
      await database.execute(
        drizzleSql`ALTER TABLE pg_temp.creator_profiles DROP COLUMN avatar_url`
      );
      expect(await creator()).toBeNull();
      await expect(
        getAudienceServerData({
          userId,
          selectedProfileId: profileId,
          searchParams: {},
          memberId: 'invalid-uuid',
        })
      ).rejects.toMatchObject({ cause: { code: '22P02' } });
      expect(session).toHaveBeenCalledTimes(1);
      expect(probe).not.toHaveBeenCalled();
    });
  });
});
