// @vitest-environment node

import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { fanSignupQuery } from '@/lib/audience/fan-identity';
import { anonymousMember, visitorKey } from '@/lib/audience/member-scope';
import { audienceMembers } from '@/lib/db/schema/analytics';
import { upsertPromoAudienceMember } from '@/lib/notifications/otp-service';

const client = await PGlite.create();
const database = drizzle(client);
vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: (run: (tx: typeof database) => unknown) =>
    run(database),
}));
vi.mock('@/lib/error-tracking', () => ({
  captureError: (_message: string, error: Error) => {
    throw error;
  },
}));
beforeAll(async () => {
  await client.exec(`CREATE TABLE audience_members (
    id uuid default gen_random_uuid(), creator_profile_id text, fingerprint text,
    type text, display_name text, email text, phone text, attribution_source text,
    first_seen_at timestamp, last_seen_at timestamp, visits int, engagement_score int,
    intent_level text, device_type text, referrer_history jsonb, latest_actions jsonb,
    geo_city text, geo_country text, latest_referrer_url text, latest_action_label text,
    spotify_connected boolean, purchase_count integer, has_active_alerts boolean,
    active_alert_channels jsonb, last_alert_confirmed_at timestamp, utm_params jsonb,
    tags jsonb, created_at timestamp, updated_at timestamp,
    UNIQUE (creator_profile_id, fingerprint))`);
});
beforeEach(async () => {
  await client.exec('TRUNCATE audience_members');
});
afterAll(async () => {
  await client.close();
});
const promo = (email: string, artist = 'artist-a', ip = '192.0.2.1') =>
  upsertPromoAudienceMember(artist, email, ip, 'Test Phone');
async function emails() {
  return (
    await client.query<{ email: string }>(
      'SELECT email FROM audience_members ORDER BY email'
    )
  ).rows.map(row => row.email);
}
it('keeps two promo fans on the same network and phone model separate', async () => {
  await Promise.all([promo('a@example.com'), promo('b@example.com')]);
  expect(await emails()).toEqual(['a@example.com', 'b@example.com']);
});
it('counts the same email twice as one fan across networks', async () => {
  await Promise.all([
    promo('a@example.com'),
    promo('a@example.com', 'artist-a', '198.51.100.1'),
  ]);
  expect(await emails()).toEqual(['a@example.com']);
});
it('keeps the same email at two artists separate', async () => {
  await promo('a@example.com');
  await promo('a@example.com', 'artist-b');
  expect(await emails()).toHaveLength(2);
});

it.each(['email', 'sms'] as const)(
  'keeps distinct %s contacts separate on one device',
  async channel => {
    const contacts =
      channel === 'email'
        ? [{ email: 'a@example.com' }, { email: 'b@example.com' }]
        : [{ phone: '+12025550101' }, { phone: '+12025550102' }];
    await Promise.all(
      [...contacts, ...contacts].map(contact =>
        database.execute(fanSignupQuery('artist-a', contact))
      )
    );
    expect(await emails()).toHaveLength(2);
  }
);
it('never matches a stranger to a named fan by network, even on a legacy row', async () => {
  await client.exec(`INSERT INTO audience_members(type,email,phone,fingerprint) VALUES
    ('email','a@example.com',NULL,'shared'),('anonymous',NULL,'+12025550101','shared'),
    ('anonymous','b@example.com',NULL,'shared'),('anonymous',NULL,NULL,'shared')`);
  const rows = await database
    .select({ email: audienceMembers.email, phone: audienceMembers.phone })
    .from(audienceMembers)
    .where(anonymousMember());
  expect(rows).toEqual([{ email: null, phone: null }]);
});

it('counts a fresh anonymous visit when a legacy contact owns the fingerprint', async () => {
  await client.exec(`INSERT INTO audience_members(creator_profile_id,type,email,fingerprint)
    VALUES ('artist-a','email','a@example.com','shared')`);
  const key = visitorKey('artist-a', 'shared');
  await database.insert(audienceMembers).values({
    creatorProfileId: 'artist-a',
    type: 'anonymous',
    fingerprint: key,
    visits: 1,
  });
  expect(await emails()).toEqual(['a@example.com', null]);
});
