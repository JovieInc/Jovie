import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from 'vitest';
import { operatingRows } from '@/lib/db/ovie-operating-rows';
import { getFirstWeekActivity } from '@/lib/db/queries/analytics';
import { openRelease } from '../release-start';
import type { Facts } from './rules';
import { lifecycleJob, processOwner } from './server';

const { load, send, candidates } = vi.hoisted(() => ({
  load: vi.fn<() => Promise<Facts>>(),
  send: vi.fn(),
  candidates: vi.fn(),
}));
let client: PGlite;
let database: ReturnType<typeof drizzle>;
vi.mock('@/lib/auth/session', () => ({}));
vi.mock('@/lib/db', () => ({
  get db() {
    return database;
  },
}));
vi.mock('@/lib/email/gateway', () => ({ sendStreamEmail: send }));
vi.mock('@/lib/recovery/email', () => ({
  buildUnsubscribeUrl: () => 'https://example.org/unsubscribe',
}));
vi.mock('./facts.server', () => ({ loadFacts: load, candidates }));
vi.mock('@/lib/founder-welcome/server', () => {
  throw new Error('Lifecycle mail must not load founder cards');
});

const published = Date.parse('2027-01-01T16:00:00Z');
const day = 86400000;
const owner: Facts = {
  userId: 'owner',
  profileId: 'artist',
  entryId: null,
  handle: 'artist',
  name: null,
  zone: 'America/Los_Angeles',
  email: 'owner@example.org',
  started: published,
  pageCreated: published,
  published,
  live: true,
  paid: false,
  early: false,
  welcomed: false,
  suppressed: false,
  replied: false,
  support: false,
  visits: 0,
  taps: 0,
  fans: 0,
};

beforeAll(async () => {
  client = new PGlite();
  database = drizzle(client);
  await client.exec(`
    CREATE TABLE ovie_operating_kv(key text primary key,value jsonb not null,updated_at timestamptz not null);
    CREATE TABLE notification_subscriptions(creator_profile_id text, confirmed_at timestamp, source text);
    CREATE TABLE click_events(creator_profile_id text, created_at timestamp, link_type text, is_bot boolean);
  `);
}, 60_000);
afterAll(async () => client?.close());
beforeEach(async () => {
  vi.resetAllMocks();
  await client.exec('DELETE FROM ovie_operating_kv');
});
afterEach(() => vi.useRealTimers());

it('ignores sign-ups and fans from before the first run, and sends for the next ones', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const release = published + 2 * 3600000;
  const before: Facts = {
    ...owner,
    live: false,
    published: undefined,
    code: 'ABC123',
    finished: published,
    firstFan: published,
  };
  candidates.mockResolvedValue([{ userId: owner.userId }]);
  load.mockResolvedValue(before);
  send.mockResolvedValue({ status: 'sent' });
  vi.setSystemTime(release);
  expect(await processOwner({ profileId: owner.profileId })).toBe(0);
  expect(await lifecycleJob()).toEqual({ sent: 0 });
  vi.setSystemTime(release + 3 * 3600000);
  expect(await lifecycleJob()).toEqual({ sent: 0 });
  // An earlier account stays out even when the fan is new.
  load.mockResolvedValue({ ...before, firstFan: release + 1 });
  expect(await processOwner({ profileId: owner.profileId })).toBe(0);
  expect(send).not.toHaveBeenCalled();
  const at = release + 1;
  load.mockResolvedValue({
    ...before,
    started: at,
    pageCreated: at,
    finished: at,
    firstFan: at,
  });
  expect(await lifecycleJob()).toEqual({ sent: 1 });
  expect(await processOwner({ profileId: owner.profileId })).toBe(1);
  expect(send.mock.calls.map(([mail]) => mail.purpose)).toEqual([
    'confirm',
    'fan',
  ]);
});

it('releases a cancelled claim, serializes concurrent cron runs and keeps a separate first-fan claim', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const ten = published + 3 * day + 2 * 3600000;
  await openRelease(published);
  vi.setSystemTime(ten);
  candidates.mockResolvedValue([{ userId: owner.userId }]);
  load
    .mockResolvedValueOnce(owner)
    .mockResolvedValueOnce({ ...owner, visits: 1 })
    .mockResolvedValue(owner);
  send.mockResolvedValue({ status: 'sent' });
  expect(await lifecycleJob()).toEqual({ sent: 0 });
  expect(send).not.toHaveBeenCalled();
  const key = 'lifecycle:person:owner';
  expect(await operatingRows.get(key)).toEqual({});
  await Promise.all([lifecycleJob(), lifecycleJob()]);
  await lifecycleJob();
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({ purpose: 'share' })
  );
  load.mockResolvedValue({ ...owner, firstFan: ten, fans: 1, visits: 1 });
  const target = { profileId: owner.profileId };
  expect(await processOwner(target)).toBe(1);
  expect(await processOwner(target)).toBe(0);
  expect(send).toHaveBeenCalledTimes(2);
  expect(await operatingRows.get(key)).toEqual({ share: ten, fan: ten });
});

it('counts only confirmed organic fans and real listens inside the first week', async () => {
  await client.exec(`
    INSERT INTO notification_subscriptions VALUES
      ('artist','2027-01-01 15:00','csv'),('artist',NULL,'page'),
      ('other','2027-01-01 15:00','page'),('artist','2027-01-02 16:00','page'),
      ('artist','2027-01-08 16:00','page');
    INSERT INTO click_events VALUES
      ('artist','2027-01-01 16:00','listen',false),('artist','2027-01-02','listen',true),
      ('artist','2027-01-02','social',false),('artist','2027-01-08 16:00','listen',false);
  `);
  expect(
    await getFirstWeekActivity(
      'artist',
      published,
      new Date(published + 8 * day)
    )
  ).toEqual({
    fans: 1,
    taps: 1,
    firstFan: published + day,
  });
});
