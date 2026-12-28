// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { expect, it, vi } from 'vitest';
import { getProfileViewDays } from '@/lib/db/queries/analytics';
import { resolveAuthorizedAnalyticsProfile } from './authorized-profile';

const execute = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: { execute },
  doesTableExist: async () => true,
}));
vi.mock('@/lib/auth/session', () => ({
  setupDbSession: vi.fn(),
  getSessionContext: async () => ({
    user: { id: 'owner' },
    profile: { userId: 'owner', id: 'artist' },
  }),
}));

it('uses local midnights across DST, excludes bots and withholds unreconciled counts', async () => {
  const client = new PGlite();
  try {
    const database = drizzle(client);
    execute.mockImplementation(query => database.execute(query));
    await client.exec(`
 create table users (id text primary key, better_auth_user_id text);
 create table recipient_preferences (better_auth_user_id text primary key, timezone text);
 create table daily_profile_views (creator_profile_id text, view_date date, view_count int);
 create table audience_members (id text, creator_profile_id text, tags jsonb);
 create table audience_actions (creator_profile_id text, audience_member_id text, event_type text, timestamp timestamptz);
 insert into users values ('owner','account');
 insert into recipient_preferences values ('account','America/New_York');
 insert into audience_members values ('fan','artist','[]'), ('crawler','artist','["bot"]');
 insert into daily_profile_views values ('artist','2026-03-08',2),('artist','2026-03-09',1),('other','2026-03-09',9);
 insert into audience_actions values
 ('artist','fan','profile_visited','2026-03-08 04:59Z'),
 ('artist','fan','profile_visited','2026-03-08 05:00Z'),
 ('artist','crawler','profile_visited','2026-03-08 05:01Z'),
 ('artist','fan','profile_visited','2026-03-09 04:00Z');
 `);
    const scope = await resolveAuthorizedAnalyticsProfile('owner');
    const read = () =>
      getProfileViewDays(scope, 7, new Date('2026-03-13T12:00Z'));
    expect(await read()).toEqual([1, 1, 1, 0, 0, 0, 0]);
    await client.exec('delete from audience_actions');
    expect(await read()).toBeUndefined();
    await client.exec("update recipient_preferences set timezone='UTC'");
    expect(await read()).toEqual([0, 2, 1, 0, 0, 0, 0]);
  } finally {
    await client.close();
  }
}, 30000);
