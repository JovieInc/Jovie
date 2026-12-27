import { sql as drizzleSql, type SQL } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { runDataRetentionCleanup } from '@/lib/analytics/data-retention';
import { db } from '@/lib/db';
import { removeYouTubeData } from '@/lib/db/remove-youtube-data';
import { artistDailySnapshots as artist } from '@/lib/db/schema/artist-daily-snapshots';
import { trackDailySnapshots as track } from '@/lib/db/schema/track-daily-snapshots';
import {
  createMigratedPglite,
  insertRow,
} from '../../../helpers/ledger-race-pglite';

const fixture = vi.hoisted(() => ({
  redis: { get: vi.fn(), set: vi.fn() },
  env: {} as Record<string, string | undefined>,
  store: null as Awaited<ReturnType<typeof createMigratedPglite>> | null,
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/env-server', () => ({ env: fixture.env }));
vi.mock('@/lib/rate-limit/redis-limiter', () => ({
  getRedisClient: () => fixture.redis,
}));
vi.mock('@/lib/db', () => ({
  get db() {
    const store = fixture.store;
    if (!store) throw new Error('Database not initialized');
    return {
      select: store.db.select.bind(store.db),
      delete: store.db.delete.bind(store.db),
      async execute(statement: SQL) {
        const result = await store.db.execute(statement);
        return { rowCount: result.affectedRows };
      },
    };
  },
}));

const profile = '12345678-1234-4234-8234-123456789abc';
const other = '12345678-1234-4234-8234-123456789def';
const channelId = 'UCabcdefghijklmnopqrstuv';
const run = () => runDataRetentionCleanup({ youtubeOnly: true });
const day = 86_400_000;
const now = Date.parse('2026-12-27T00:00:00Z');

beforeAll(async () => {
  fixture.store = await createMigratedPglite();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  await fixture.store?.client.close();
});

beforeEach(async () => {
  const { client } = fixture.store!;
  for (const key of Object.keys(fixture.env)) delete fixture.env[key];
  fixture.env.VERCEL_ENV = 'production';
  fixture.redis.get.mockReset().mockResolvedValue(null);
  fixture.redis.set.mockReset().mockResolvedValue('OK');
  await client.exec(`
    SET session_replication_role = replica;
    DELETE FROM artist_daily_snapshots;
    DELETE FROM track_daily_snapshots;
    DELETE FROM creator_profiles;
  `);
  for (const id of [profile, other]) {
    await insertRow(client, 'creator_profiles', { id, user_id: id });
    for (const age of [28, 1, 35]) {
      const instant = new Date(now - age * day).toISOString();
      const common = {
        creator_profile_id: id,
        snapshot_day: instant.slice(0, 10),
        fetched_at: instant,
      };
      await insertRow(client, 'artist_daily_snapshots', {
        ...common,
        source: age === 35 ? 'instagram' : 'youtube',
        raw_values: { channelId },
      });
      await insertRow(client, 'track_daily_snapshots', {
        ...common,
        release_id: id,
        source: age === 35 ? 'jovie_release' : 'youtube_views',
      });
    }
  }
  await client.exec('SET session_replication_role = origin');
});

async function sources(id: string) {
  const artists = await db.select().from(artist);
  const tracks = await db.select().from(track);
  return [...artists, ...tracks]
    .filter(row => row.creatorProfileId === id)
    .map(row => row.source)
    .sort();
}

it('reports before deleting and retains younger and unrelated rows', async () => {
  const report = { countsOnly: true, artistSnapshots: 2, trackSnapshots: 2 };
  expect(await run()).toEqual(report);
  expect(fixture.redis.set).toHaveBeenCalledWith(expect.any(String), report);
  expect(await sources(profile)).toHaveLength(6);
  fixture.redis.get.mockResolvedValue(report);
  expect(await run()).toEqual({ ...report, countsOnly: false });
  expect(await sources(profile)).toEqual([
    'instagram',
    'jovie_release',
    'youtube',
    'youtube_views',
  ]);
  expect(await run()).toMatchObject({ artistSnapshots: 0, trackSnapshots: 0 });
});

it.each([
  ['a preview', { VERCEL_ENV: 'preview' }],
  ['staging by name', { VERCEL_ENV: 'production', JOVIE_ENV: 'staging' }],
  [
    'staging by address',
    {
      VERCEL_ENV: 'production',
      NEXT_PUBLIC_APP_URL: 'https://staging.jov.ie',
    },
  ],
  ['an unnamed place', { VERCEL_ENV: undefined, NODE_ENV: 'production' }],
])(
  'only counts on %s, even after production has reported',
  async (_name, place) => {
    Object.assign(fixture.env, place);
    fixture.redis.get.mockResolvedValue({ countsOnly: true });
    expect(await run()).toEqual({
      countsOnly: true,
      artistSnapshots: 2,
      trackSnapshots: 2,
    });
    expect(fixture.redis.set).not.toHaveBeenCalled();
    expect(await sources(profile)).toHaveLength(6);
  }
);

it('propagates a failed report without deleting', async () => {
  fixture.redis.set.mockRejectedValueOnce(new Error('receipt failed'));
  await expect(run()).rejects.toThrow('receipt failed');
  expect(await sources(profile)).toHaveLength(6);
});

it('purges the removed channel without touching another profile', async () => {
  await removeYouTubeData(db, profile, [channelId]);
  expect(await sources(profile)).toEqual(['instagram', 'jovie_release']);
  expect(await sources(other)).toHaveLength(6);
});

it('cascades the account deletion profile step with foreign keys on', async () => {
  await db.execute(
    drizzleSql`DELETE FROM creator_profiles WHERE user_id = ${profile}`
  );
  expect(await sources(profile)).toEqual([]);
  expect(await sources(other)).toHaveLength(6);
});
