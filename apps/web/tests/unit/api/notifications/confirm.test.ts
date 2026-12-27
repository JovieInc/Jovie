// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { GET, POST } from '@/app/api/notifications/confirm/route';
import {
  generateSubscribeConfirmToken,
  newConfirmationKey,
} from '@/lib/email/subscribe-confirm-token';

vi.mock('@/lib/env-server', () => ({
  env: { RESEND_API_KEY: 'fixture-signing-only' },
}));
const store = vi.hoisted(() => ({
  db: null as unknown,
  step: vi.fn(),
  sync: vi.fn(),
}));
vi.mock('@/lib/db', () => ({
  get db() {
    return store.db;
  },
}));
vi.mock('@/lib/analytics/signup-funnel.server', () => ({
  recordFunnelStep: store.step,
}));
vi.mock('@/lib/notifications/domain', () => ({ refreshAudience: vi.fn() }));
vi.mock('@/lib/notifications/audience-alert-state', () => ({
  syncAudienceAlertState: store.sync,
}));
vi.mock('@/lib/rate-limit', () => ({
  getClientIP: () => '127.0.0.1',
  generalLimiter: { limit: async () => ({ success: true }) },
  createRateLimiter: () => ({ limit: async () => ({ success: true }) }),
}));

const id = crypto.randomUUID();
const artist = crypto.randomUUID();
const key = newConfirmationKey();
const link = () => generateSubscribeConfirmToken(id, artist, key, 'confirm');
let client: PGlite;
beforeAll(async () => {
  client = new PGlite();
  await client.exec(`CREATE TABLE notification_subscriptions (
    id uuid primary key, creator_profile_id uuid, channel text, email text,
    confirmed_at timestamptz, unsubscribed_at timestamptz, confirmation_token text, source text
  )`);
  await client.exec(
    'CREATE TABLE creator_profiles (id uuid primary key, settings jsonb)'
  );
  await client.query('INSERT INTO creator_profiles VALUES ($1,$2)', [
    artist,
    { notifications: { artistEmailReady: true } },
  ]);
  store.db = drizzle(client);
}, 30000);
afterAll(async () => client.close());
beforeEach(async () => {
  vi.clearAllMocks();
  await client.exec('TRUNCATE notification_subscriptions');
  await client.query(
    "INSERT INTO notification_subscriptions VALUES ($1,$2,'email','fan@example.invalid',NULL,NULL,$3)",
    [id, artist, key]
  );
});
async function post(
  token: string,
  action = 'confirm',
  ua = 'Android Instagram'
) {
  return POST(
    new NextRequest('https://example.invalid/api/notifications/confirm', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': ua },
      body: JSON.stringify({ artist, action, token }),
    })
  );
}
async function confirmed() {
  return (
    await client.query('SELECT confirmed_at FROM notification_subscriptions')
  ).rows[0];
}
it('leaves scanner GETs and status receipts read only', async () => {
  const request = new NextRequest(
    'https://example.invalid/api/notifications/confirm?token=' + link()
  );
  const response = await GET(request);
  expect(response.status).toBe(410);
  expect(await response.text()).toMatch(/sign up again/i);
  const receipt = generateSubscribeConfirmToken(id, artist, key, 'status');
  expect(await (await post(receipt, 'status')).json()).toEqual({
    state: 'pending',
  });
  expect((await post(receipt)).status).toBe(400);
  expect(await confirmed()).toEqual({ confirmed_at: null });
  expect(store.step).not.toHaveBeenCalled();
});
it.each(['purpose', 'sec-purpose'])(
  'does not consume a %s prefetch',
  async header => {
    const token = link();
    const response = await POST(
      new NextRequest('https://example.invalid/api/notifications/confirm', {
        method: 'POST',
        headers: {
          [header]: 'prefetch;prerender',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ artist, action: 'confirm', token }),
      })
    );
    expect(response.status).toBe(503);
    expect(await confirmed()).toEqual({ confirmed_at: null });
    expect(store.step).not.toHaveBeenCalled();
    expect((await post(token)).status).toBe(200);
  }
);
it('rejects expired, altered and wrong-artist links without a write', async () => {
  const expired = generateSubscribeConfirmToken(
    id,
    artist,
    key,
    'confirm',
    Date.now() - 25 * 3600000
  );
  for (const token of [
    expired,
    link() + '0',
    generateSubscribeConfirmToken(id, crypto.randomUUID(), key, 'confirm'),
  ]) {
    const response = await post(token);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ state: 'invalid' });
  }
  expect(await confirmed()).toEqual({ confirmed_at: null });
});
it('counts a confirmation that began on a song page apart from the rest', async () => {
  await client.query(
    "UPDATE notification_subscriptions SET source = 'release_page'"
  );
  await post(link());
  expect(store.step).toHaveBeenCalledWith(
    expect.objectContaining({ step: 'confirmed', surface: 'release' })
  );
});
it.each([
  ['Android Instagram', 'Android', true],
  ['iPhone', 'iPhone', false],
  ['Mozilla', 'other', false],
] as const)(
  'confirms once across browsers and racing taps on %s',
  async (ua, device, inAppBrowser) => {
    const token = link();
    const requests = await Promise.all([
      post(token, 'confirm', ua),
      post(token, 'confirm', ua),
    ]);
    const first = await requests[0].json();
    expect(first.state).toBe('confirmed');
    expect((await requests[1].json()).state).toBe('confirmed');
    const stamp = await confirmed();
    expect(stamp).toEqual({ confirmed_at: expect.any(Date) });
    expect((await post(token)).status).toBe(200);
    expect(await confirmed()).toEqual(stamp);
    expect(await (await post(first.receipt, 'status')).json()).toEqual({
      state: 'confirmed',
    });
    expect(store.step).toHaveBeenCalledTimes(1);
    expect(store.step).toHaveBeenCalledWith({
      funnel: 'fan_subscribe',
      step: 'confirmed',
      cohort: expect.any(String),
      device,
      inAppBrowser,
    });
    expect(store.sync).toHaveBeenCalledTimes(1);
  }
);

it('issues the management cookie only to the first confirming browser', async () => {
  const token = link();
  const first = await post(token);
  const result = await first.json();
  expect(result.canShare).toBe(true);
  expect(first.headers.get('set-cookie')).toMatch(/jv_sub_mgmt=.*HttpOnly/i);
  const second = await post(token);
  expect(await second.json()).toMatchObject({ already: true });
  expect(second.headers.get('set-cookie')).toBeNull();
  const status = await post(result.receipt, 'status');
  expect(status.headers.get('set-cookie')).toBeNull();
  expect(await status.json()).toEqual({ state: 'confirmed' });
  expect((await post(result.receipt, 'share')).status).toBe(400);
  await client.exec(
    'UPDATE notification_subscriptions SET unsubscribed_at=now()'
  );
  expect((await post(token)).status).toBe(400);
});
it('rejects a replaced link even if the same address is still pending', async () => {
  const token = link();
  await client.query(
    'UPDATE notification_subscriptions SET confirmation_token=$1',
    [newConfirmationKey()]
  );
  expect((await post(token)).status).toBe(400);
  expect(await confirmed()).toEqual({ confirmed_at: null });
});
