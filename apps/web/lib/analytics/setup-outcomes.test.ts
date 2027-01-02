// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { sql as drizzleSql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { expect, it, vi } from 'vitest';
import { setupOutcomesQuery } from './setup-outcomes';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/server-analytics', () => ({ trackServerEvent: vi.fn() }));
const database = vi.hoisted(() => ({
  current: null as ReturnType<typeof drizzle> | null,
}));
vi.mock('@/lib/db', () => ({
  get db() {
    return database.current;
  },
}));

it('counts only mature public claims, post-claim opens and first-week content', async () => {
  const client = new PGlite();
  try {
    const db = drizzle(client);
    database.current = db;
    const { getSummerFunnel } = await import('./signup-funnel.server');
    const read = () => getSummerFunnel(new Date('2026-12-22T00:00:00Z'));
    await client.exec(`
      create table users(id int primary key,email text);
      create table creator_profiles(id int primary key,user_id int,claimed_at timestamp,spotify_id text,is_claimed boolean,is_public boolean);
      create table server_analytics_events(event_name text,occurred_at timestamptz,properties jsonb);
      create index event_time on server_analytics_events(event_name,occurred_at);
      create table daily_profile_views(creator_profile_id int,view_date date,updated_at timestamp,primary key(creator_profile_id,view_date));
      create table tour_dates(profile_id int,created_at timestamptz);
      create table social_links(creator_profile_id int,created_at timestamp);
      create table discog_releases(creator_profile_id int,created_at timestamp);
      create table merch_cards(creator_profile_id int,created_at timestamp);
    `);
    expect((await read()).setupOutcomes).toMatchObject({
      everyone: { started: 0, share: null },
      withoutSpotify: { started: 0, share: null },
    });
    await client.exec(`
      insert into users values(1,'mira@fixturemusic.co'),(2,'qa@example.com');
      insert into creator_profiles
        select n,case when n=4 then 2 else 1 end,'2026-12-10 12:00',case when n=3 then 'artist' end,true,n<>5 from generate_series(1,8) n;
      insert into daily_profile_views values
        (1,'2026-12-10','2026-12-10 12:01'),(2,'2026-12-10','2026-12-10 11:59'),
        (3,'2026-12-19','2026-12-19'),(4,'2026-12-11','2026-12-11'),(5,'2026-12-11','2026-12-11');
      insert into tour_dates values(1,'2026-12-11');
      insert into social_links values(2,'2026-12-17 12:00'),(8,'2026-12-18');
      insert into discog_releases values(6,'2026-12-12');
      insert into merch_cards values(7,'2026-12-13');
      insert into server_analytics_events
        select 'funnel_step','2026-12-10',jsonb_build_object('funnel_id','artist_signup','step','onboarding_started',
          'outcome',case when n<=20 then 'reached' else 'dropped' end,
          'reason',case when n=21 then 'no_match' else 'not_listed' end,
          'cohort',case when n=41 then 'synthetic' else 'unattributed' end)
        from generate_series(1,41) n;
    `);
    const result = await read();
    expect(result.setupOutcomes).toMatchObject({
      everyone: { started: 20, pages: 6, opened: 1, share: 0.05 },
      withoutSpotify: { started: 20, saved: 5, populated: 4, share: 0.2 },
    });
    const query = setupOutcomesQuery('2026-12-08', '2026-12-15');
    const plan = await db.execute(drizzleSql`EXPLAIN ANALYZE ${query}`);
    expect(JSON.stringify(plan.rows)).toContain('daily_profile_views');
    await client.exec('drop table daily_profile_views');
    const partial = await read();
    expect(partial.setupOutcomes).toBeUndefined();
    expect(partial.windows).toEqual(result.windows);
  } finally {
    await client.close();
  }
}, 30000);
