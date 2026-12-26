// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import * as opt from '@/app/api/audience/opt-in/route';
import * as tips from '@/app/api/audience/unsubscribe/route';
import * as updates from '@/app/api/changelog/unsubscribe/route';
import * as verify from '@/app/api/changelog/verify/route';
import * as confirm from '@/app/api/notifications/confirm/route';
import * as oneClick from '@/app/api/notifications/unsubscribe/one-click/route';
import * as artist from '@/app/api/notifications/unsubscribe/route';
import * as invites from '@/app/api/unsubscribe/claim-invites/route';
import * as recovery from '@/app/api/unsubscribe/recovery/route';
import { createColonTokenFns } from '@/lib/email/hmac-token';
import { signOneClickUnsubscribeToken } from '@/lib/email/one-click-unsubscribe-token';
import { generateOptInToken } from '@/lib/email/opt-in-token';
import { generateUnsubscribeToken } from '@/lib/email/unsubscribe-token';

const store = vi.hoisted(() => ({ db: null as unknown, suppress: vi.fn() }));
vi.mock('@/lib/db', () => ({
  get db() {
    return store.db;
  },
}));
vi.mock('@/lib/env-server', () => ({
  env: { RESEND_API_KEY: 're_test_fixture_only' },
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/notifications/suppression', () => ({
  addSuppression: store.suppress,
}));
vi.mock('@/lib/analytics/signup-funnel.server', () => ({
  recordFunnelStep: vi.fn(),
}));
vi.mock('@/lib/notifications/domain', () => ({ refreshAudience: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({
  generalLimiter: { limit: async () => ({ success: true }) },
  createRateLimiter: () => ({}),
  getClientIP: () => '127.0.0.1',
}));

const email = 'fan@example.invalid';
const id = crypto.randomUUID();
const profile = crypto.randomUUID();
const token = crypto.randomUUID();
const old = generateUnsubscribeToken(email);
const fan = signOneClickUnsubscribeToken(id, email);
const consent = generateOptInToken(email, profile);
const legacy = createColonTokenFns({
  domain: 'jovie:subscribe-confirm-token-secret',
  emailIndex: 1,
}).sign(id, email);
const client = new PGlite();
beforeAll(async () => {
  await client.exec(`
 CREATE TABLE discog_releases(id uuid,creator_profile_id uuid,title text,release_type text,release_date timestamp,artwork_url text,deleted_at timestamp,status text,reveal_date timestamp);
 CREATE TABLE provider_links(release_id uuid,owner_type text,url text);
 CREATE TABLE library_asset_approval_statuses(asset_id text,creator_profile_id uuid,approval_status text,profile_visibility text);
 INSERT INTO discog_releases VALUES ('${id}','${profile}','Night Ferry','single','2025-12-12','/img/demo-artists/ivo-lindqvist/night-ferry.webp',null,'released',null);
 INSERT INTO provider_links VALUES ('${id}','release','https://example.invalid');
 INSERT INTO library_asset_approval_statuses VALUES ('${id}','${profile}','approved','visible');
 CREATE TABLE creator_profiles(id uuid,display_name text,username_normalized text,avatar_url text,is_public boolean,is_claimed boolean);
 CREATE TABLE tip_audience(id uuid,profile_id uuid,email text,marketing_opt_in boolean default false,unsubscribed boolean default false,updated_at timestamp);
 CREATE TABLE audience_members(id uuid,creator_profile_id uuid,email text,has_active_alerts boolean,active_alert_channels jsonb,last_alert_confirmed_at timestamp,updated_at timestamp);
 CREATE TABLE notification_subscriptions(id uuid,creator_profile_id uuid,email text,channel text,unsubscribed_at timestamp,confirmed_at timestamp);
 CREATE TABLE product_update_subscribers(id uuid,unsubscribe_token uuid,unsubscribed_at timestamp,updated_at timestamp,verification_token uuid,verified boolean default false,token_expires_at timestamp);
 `);
  store.db = drizzle(client);
}, 30000);
afterAll(async () => client.close());
beforeEach(async () => {
  store.suppress.mockReset().mockResolvedValue({ success: true });
  await client.exec(`
 TRUNCATE creator_profiles,tip_audience,notification_subscriptions,product_update_subscribers;
 INSERT INTO creator_profiles VALUES ('${profile}','Ivo Lindqvist','artist','/img/demo-artists/ivo-lindqvist/white-building.webp',true,true);
 INSERT INTO tip_audience(id,profile_id,email) VALUES ('${id}','${profile}','${email}');
 INSERT INTO notification_subscriptions VALUES ('${id}','${profile}','${email}','email',null,null);
 INSERT INTO product_update_subscribers(id,unsubscribe_token,verification_token,token_expires_at) VALUES ('${id}','${token}','${token}',now()+interval '1 hour');
 `);
});
function request(value: string | null, method = 'GET', body?: string) {
  if (!value) throw new Error('Expected signed fixture token');
  return new NextRequest(
    'https://example.invalid/api/email?token=' + encodeURIComponent(value),
    {
      method,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    }
  );
}
async function row(sql: string) {
  return (await client.query(sql)).rows[0];
}
const rfc = 'List-Unsubscribe=One-Click';

it('scanner visits never opt in or unsubscribe and never echo the address or bearer', async () => {
  for (const [route, key] of [
    [tips, old],
    [opt, consent],
    [artist, fan],
    [updates, token],
    [verify, token],
    [invites, old],
    [recovery, old],
  ] as const) {
    const response = await route.GET(request(key));
    expect(response.status).toBe(200);
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const html = await response.text();
    expect(html).toContain('<form method="post">');
    expect(html).not.toContain(email);
    expect(html).not.toContain(key);
  }
  expect(store.suppress).not.toHaveBeenCalled();
  expect(
    await row('SELECT unsubscribed,marketing_opt_in FROM tip_audience')
  ).toEqual({ unsubscribed: false, marketing_opt_in: false });
  expect(
    await row(
      'SELECT confirmed_at,unsubscribed_at FROM notification_subscriptions'
    )
  ).toEqual({ confirmed_at: null, unsubscribed_at: null });
  expect(
    await row('SELECT verified,unsubscribed_at FROM product_update_subscribers')
  ).toEqual({ verified: false, unsubscribed_at: null });
});
it('preserves old address-wide tip links without attributing two subscriptions to one artist', async () => {
  await client.exec(
    `INSERT INTO tip_audience(email) VALUES ('${email}'),('other@example.invalid')`
  );
  expect(await (await tips.GET(request(old))).text()).not.toContain('Ivo');
  expect(await (await tips.POST(request(old, 'POST'))).text()).toContain(
    'You’re unsubscribed'
  );
  expect(
    await row('SELECT count(*)::int AS n FROM tip_audience WHERE unsubscribed')
  ).toEqual({ n: 2 });
  expect(
    await row(
      "SELECT unsubscribed FROM tip_audience WHERE email='other@example.invalid'"
    )
  ).toEqual({ unsubscribed: false });
});
it('confirms the signed tip opt-in only after a press', async () => {
  expect(await (await opt.POST(request(consent, 'POST'))).text()).toContain(
    'You’re on the list'
  );
  expect(await row('SELECT marketing_opt_in FROM tip_audience')).toEqual({
    marketing_opt_in: true,
  });
});
it('uses the old confirmation signature for a public destination only', async () => {
  const response = await confirm.GET(request(legacy));
  expect(response.status).toBe(410);
  const html = await response.text();
  expect(html).toContain('href="/artist"');
  expect(html).toContain('Night Ferry');
  expect(
    await row('SELECT confirmed_at FROM notification_subscriptions')
  ).toEqual({ confirmed_at: null });
  await client.exec('UPDATE creator_profiles SET is_public=false');
  expect(await (await confirm.GET(request(legacy))).text()).not.toContain(
    'Ivo'
  );
});
it('supports browser and RFC 8058 paths independently, including duplicate mail POSTs', async () => {
  expect((await oneClick.GET(request(fan))).status).toBe(303);
  for (const submit of [artist.POST, oneClick.POST]) {
    await client.exec(
      'UPDATE notification_subscriptions SET unsubscribed_at=null'
    );
    const response = await submit(request(fan, 'POST', rfc));
    expect(response.status).toBe(200);
    if (submit === oneClick.POST)
      expect(await response.json()).toEqual({ ok: true });
    else
      expect(await response.text()).toContain(
        'No more emails from Ivo Lindqvist'
      );
    expect(
      await row('SELECT unsubscribed_at FROM notification_subscriptions')
    ).toEqual({ unsubscribed_at: expect.any(Date) });
  }
  expect(await (await oneClick.POST(request(fan, 'POST', rfc))).json()).toEqual(
    { ok: true }
  );
  for (const route of [invites, recovery]) {
    expect((await route.POST(request(old, 'POST', rfc))).status).toBe(200);
  }
  expect(
    store.suppress.mock.calls.map(([address, , source]) => [address, source])
  ).toEqual([
    [email, 'claim_invite_unsubscribe'],
    [email, 'recovery_unsubscribe'],
  ]);
  for (const route of [updates.POST, updates.POST, updates.GET]) {
    expect(await (await route(request(token, 'POST', rfc))).text()).toContain(
      'You’re unsubscribed'
    );
  }
  expect(
    await row('SELECT unsubscribed_at FROM product_update_subscribers')
  ).toEqual({ unsubscribed_at: expect.any(Date) });
});
it('does not let an expired verification or forged unsubscribe change preferences', async () => {
  await client.exec(
    "UPDATE product_update_subscribers SET token_expires_at=now()-interval '1 hour'"
  );
  expect((await verify.POST(request(token, 'POST'))).status).toBe(410);
  for (const route of [invites, recovery, artist, oneClick, tips, updates]) {
    expect((await route.POST(request('bad', 'POST', rfc))).status).toBe(400);
  }
  expect(store.suppress).not.toHaveBeenCalled();
  expect(
    await row('SELECT verified,unsubscribed_at FROM product_update_subscribers')
  ).toEqual({ verified: false, unsubscribed_at: null });
});
it('accepts a legacy form token and gives a retry on suppression failure', async () => {
  const form = () =>
    new NextRequest('https://example.invalid/api/unsubscribe/claim-invites', {
      method: 'POST',
      body: new URLSearchParams({ token: old ?? '' }),
    });
  expect((await invites.POST(form())).status).toBe(200);
  store.suppress.mockResolvedValueOnce({ success: false });
  const response = await recovery.POST(request(old, 'POST'));
  expect(response.status).toBe(500);
  expect(await response.text()).toContain('Try Again');
});
