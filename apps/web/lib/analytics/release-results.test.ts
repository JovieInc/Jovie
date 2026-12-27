// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { getReleaseResults } from '@/lib/db/queries/release-results';

const client = new PGlite();
const database = drizzle(client);
const execute = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({ db: { execute } }));

beforeAll(async () => {
  execute.mockImplementation(query => database.execute(query));
  await client.exec(`
    create table users (id text primary key, better_auth_user_id text);
    create table creator_profiles (id text primary key, user_id text);
    create table recipient_preferences (better_auth_user_id text primary key, timezone text);
    create table discog_releases (id text primary key, creator_profile_id text, release_date timestamp, deleted_at timestamp);
    create table click_events (creator_profile_id text, created_at timestamp, metadata jsonb, is_bot boolean, link_type text, audience_member_id text);
    create index idx_click_events_non_bot on click_events(creator_profile_id, created_at) where is_bot = false;
    insert into users values ('owner', 'account');
    insert into creator_profiles values ('artist', 'owner');
    insert into recipient_preferences values ('account', 'America/New_York');
    insert into discog_releases values ('song', 'artist', '2026-03-07', null), ('empty','artist','2026-03-07',null);
    insert into click_events
    select artist, at_utc::timestamp, jsonb_build_object('contentId', id, 'contentType', kind, 'provider', service, 'source', origin),
      bot, 'listen', 'repeat-visitor'
    from (values
      ('artist','2026-03-07 04:59:59','song','release','spotify','link',false),
      ('artist','2026-03-07 05:00','song','release','spotify','link',false),
      ('artist','2026-03-08 07:00','song','release','spotify','link',false),
      ('artist','2026-03-14 03:59','song','release','tidal','link',true),
      ('artist','2026-03-14 03:59','song','release','tidal','preferred_dsp',false),
      ('artist','2026-03-14 03:59','song','release','tidal','redirect',false),
      ('artist','2026-03-14 03:59','song','track','tidal','link',false),
      ('artist','2026-03-14 03:59','other','release','tidal','link',false),
      ('other','2026-03-14 03:59','song','release','tidal','link',false),
      ('artist','2026-03-14 03:59','song','release',null,'link',false),
      ('artist','2026-03-14 03:59','song','release','tiktok_sound','link',false),
      ('artist','2026-03-15 03:59:59','song','release','apple_music','link',false),
      ('artist','2026-03-15 04:00','song','release','spotify','link',false)
    ) as events(artist,at_utc,id,kind,service,origin,bot);
    insert into click_events select 'artist', '2025-01-01'::timestamp + i * interval '1 minute', '{}', false, 'listen', null from generate_series(1,20000) i;
    analyze click_events;
  `);
}, 30000);

afterAll(() => client.close());

it('counts both taps by one visitor and ends at local midnight after day 7 across DST', async () => {
  const report = await getReleaseResults(
    'artist',
    'song',
    new Date('2026-03-16Z')
  );
  expect(report).toEqual({
    throughDay: 7,
    complete: true,
    timeZone: 'America/New_York',
    taps: expect.arrayContaining([
      { provider: 'spotify', taps: 2 },
      { provider: 'apple_music', taps: 1 },
    ]),
  });
  expect(report?.taps).toHaveLength(2);
});

it('stops at the current instant and distinguishes partial, upcoming, empty and foreign releases', async () => {
  const now = new Date('2026-03-08T06:00Z');
  expect(await getReleaseResults('artist', 'song', now)).toMatchObject({
    throughDay: 1,
    complete: false,
    taps: [{ provider: 'spotify', taps: 1 }],
  });
  expect(
    await getReleaseResults('artist', 'song', new Date('2026-03-07T04:59Z'))
  ).toBeNull();
  expect((await getReleaseResults('artist', 'empty', now))?.taps).toEqual([]);
  expect(await getReleaseResults('other', 'song', now)).toBeNull();
});

it('uses a bounded index scan over the event fixture', async () => {
  const { sql: drizzleSql } = await import('drizzle-orm');
  await getReleaseResults('artist', 'song', new Date('2026-03-16Z'));
  const [query] = execute.mock.lastCall ?? [];
  const plan = await database.execute(
    drizzleSql`explain (analyze, buffers, format json) ${query}`
  );
  const json = JSON.stringify(plan.rows);
  const [row] = plan.rows as Array<{
    'QUERY PLAN': Array<{ Plan: Record<string, number> }>;
  }>;
  const root = row['QUERY PLAN'][0].Plan;
  expect(root['Shared Hit Blocks'] + root['Shared Read Blocks']).toBeLessThan(
    20
  );
  expect(json).toContain('idx_click_events_non_bot');
  expect(json).toMatch(/Index Cond[^}]*created_at >=[^}]*created_at </);
});
