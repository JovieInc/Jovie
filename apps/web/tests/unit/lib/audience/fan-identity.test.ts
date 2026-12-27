// @vitest-environment node

import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { browserKey, returningFan } from '@/lib/audience/browser-key';
import { fanNameQuery, fanSignupQuery } from '@/lib/audience/fan-identity';
import { anonymousMember, visitorKey } from '@/lib/audience/member-scope';
import { audienceMembers } from '@/lib/db/schema/analytics';
import { upsertPromoAudienceMember } from '@/lib/notifications/otp-service';
import { handleVerifiedInbound } from '@/lib/notifications/sms-webhook';

const client = await PGlite.create();
const database = drizzle(client);
vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: (run: (tx: typeof database) => unknown) =>
    run(database),
}));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: (_message: string, error: Error) => {
    throw error;
  },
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
    UNIQUE (creator_profile_id, fingerprint)); CREATE TABLE audience_actions (
      creator_profile_id text, legacy_key text, audience_member_id uuid, label text,
      event_type text, confidence text, timestamp timestamptz,
      UNIQUE(audience_member_id,legacy_key))`);
});
beforeEach(async () => {
  await client.exec('TRUNCATE audience_members,audience_actions');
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

const consume = vi.hoisted(() => vi.fn());
// The first-fan email has its own suite and database.
vi.mock('@/lib/email/lifecycle/events', () => ({ fanConfirmed: vi.fn() }));
vi.mock('@/lib/notifications/sms-intents', () => ({
  consumeIntentByCode: consume,
  hashIntentCode: vi.fn(),
}));
vi.mock('@/lib/notifications/audience-alert-state', () => ({
  syncAudienceAlertState: vi.fn(),
}));
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (run: (tx: unknown) => unknown) =>
    run({
      insert: () => ({ values: () => ({ onConflictDoUpdate: vi.fn() }) }),
      execute: database.execute.bind(database),
    }),
}));

const aid = 'jv_aid=00000000-0000-4000-8000-000000000001';
function visitor(
  cookie = aid,
  country = 'US',
  extra: Record<string, string> = {}
) {
  return browserKey(
    new NextRequest('https://example.com', {
      headers: { cookie, 'x-vercel-ip-country': country, ...extra },
    }),
    'artist-a'
  );
}

it.each([
  ['refused', aid + '; jv_tracking_consent=rejected', 'US', {}],
  ['required but pending', aid, 'DE', {}],
  ['GPC', aid, 'US', { 'sec-gpc': '1' }],
  ['DNT', aid, 'US', { dnt: '1' }],
  ['missing browser id', '', 'US', {}],
  [
    'analytics refused',
    aid + '; jv_cc={"essential":true,"analytics":false,"marketing":true}',
    'US',
    {},
  ],
] as const)(
  'does not join when consent or identity is unavailable: %s',
  async (_, cookie, country, extra) => {
    const key = visitor(cookie, country, extra);
    expect(key).toBeNull();
    expect(await returningFan(database, 'artist-a', key)).toBeNull();
  }
);

it('links only the consenting sign-up browser and fails closed on a shared browser', async () => {
  const key = visitor(
    aid + '; jv_cc={"essential":true,"analytics":true,"marketing":true}',
    'DE'
  );
  expect(key).toBeTruthy();
  await upsertPromoAudienceMember('artist-a', 'a@example.com', null, null, key);
  await upsertPromoAudienceMember('artist-a', 'a@example.com', null, null, key);
  const [member] = await database
    .select({ id: audienceMembers.id })
    .from(audienceMembers);
  expect(await returningFan(database, 'artist-a', visitor())).toBe(member.id);
  expect(await returningFan(database, 'artist-b', key)).toBeNull();
  expect(
    await returningFan(database, 'artist-a', visitor(aid.replace(/1$/, '2')))
  ).toBeNull();
  await upsertPromoAudienceMember('artist-a', 'b@example.com', null, null, key);
  expect(await returningFan(database, 'artist-a', key)).toBeNull();
  expect(await emails()).toHaveLength(2);
});

it('uses the supplied name and never replaces it with Subscriber', async () => {
  await promo('a@example.com');
  await database.execute(fanNameQuery('artist-a', 'a@example.com', 'Luna'));
  await promo('a@example.com');
  await database.execute(
    fanNameQuery('artist-a', 'a@example.com', 'Subscriber')
  );
  expect(
    (await client.query('SELECT display_name FROM audience_members')).rows
  ).toEqual([{ display_name: 'Luna' }]);
});

it('leaves legacy duplicates unnamed and unlinked', async () => {
  await client.exec(`INSERT INTO audience_members(creator_profile_id,type,email)
    VALUES ('artist-a','email','a@example.com'),('artist-a','email','A@example.com')`);
  const key = visitor();
  await upsertPromoAudienceMember('artist-a', 'a@example.com', null, null, key);
  await database.execute(fanNameQuery('artist-a', 'a@example.com', 'Luna'));
  expect(await returningFan(database, 'artist-a', key)).toBeNull();
  expect(
    (await client.query('SELECT display_name FROM audience_members')).rows
  ).toEqual([{ display_name: null }, { display_name: null }]);
});

it('creates two fans only after confirmed JOINs on the same network and phone model', async () => {
  const join = (phone: string) =>
    handleVerifiedInbound({
      verified: {
        message: {
          provider: 'twilio',
          messageId: 'fixture',
          fromPhone: phone,
          toPhone: '+12025550100',
          body: 'JOIN ABCD2345',
        },
        rawBody: '',
        providerEventId: 'fixture',
        keyUsed: 'primary',
      },
      webhookEventId: 'fixture',
      nativeSmsEnabled: true,
    });
  consume.mockResolvedValueOnce({ status: 'expired' });
  expect((await join('+12025550101')).kind).toBe('join_expired');
  expect(await emails()).toHaveLength(0);
  consume.mockResolvedValue({
    status: 'confirmed',
    intent: {
      creatorProfileId: 'artist-a',
      metadata: { browserHash: visitor() },
    },
  });
  await Promise.all([join('+12025550101'), join('+12025550102')]);
  expect(
    (await client.query('SELECT phone FROM audience_members ORDER BY phone'))
      .rows
  ).toEqual([{ phone: '+12025550101' }, { phone: '+12025550102' }]);
});
