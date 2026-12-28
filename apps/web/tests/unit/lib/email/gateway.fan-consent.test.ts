// @vitest-environment node
import { globSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const store = vi.hoisted(() => ({
  db: null as unknown,
  send: vi.fn(async () => ({ ok: true, messageId: 'recorded' })),
}));
vi.mock('@/lib/db', () => ({
  get db() {
    return store.db;
  },
}));
vi.mock('@/lib/email/gateway/resend-transport', () => ({
  resendTransport: { name: 'resend', configured: () => true, send: store.send },
}));
vi.mock('@/lib/utils/email', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/utils/email')>()),
  getEmailSendBlockReason: () => null,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/ovie/summer-cards.server', () => ({ getSummerCard: vi.fn() }));
vi.mock('@/lib/notifications/suppression', () => ({
  isEmailSuppressed: async () => ({ suppressed: false }),
}));
vi.mock('@/lib/rate-limit', () => ({
  createRateLimiter: () => ({ limit: async () => ({ success: true }) }),
}));

import { sendStreamEmail } from '@/lib/email/gateway';
import { sendEmail } from '@/lib/email/send';
import { GatewayEmailProvider } from '@/lib/notifications/providers/gateway';

const to = ['synthetic', 'example.invalid'].join('@');
const message = {
  stream: 'transactional',
  purpose: 'fan-subscription-confirmed',
  fanArtistId: 'artist',
  consent: 'opt-in',
  to,
  subject: 'Synthetic release',
  text: 'Release',
  html: '<p>Release</p>',
} as const;
const release = { ...message, consent: { basis: message.consent } };
const provider = new GatewayEmailProvider();
let client: PGlite;

beforeAll(async () => {
  client = new PGlite();
  await client.exec(`CREATE TABLE notification_subscriptions (
    id serial primary key, creator_profile_id text, channel text, email text,
    confirmed_at timestamptz, unsubscribed_at timestamptz
  )`);
  store.db = drizzle(client);
}, 30_000);
afterAll(async () => client.close());
beforeEach(async () => {
  store.send.mockClear();
  await client.exec('TRUNCATE notification_subscriptions');
  await client.query(
    `INSERT INTO notification_subscriptions
       (creator_profile_id, channel, email, confirmed_at, unsubscribed_at)
     VALUES ('artist', 'email', $1, NULL, NULL),
            ('other', 'email', $1, now(), NULL),
            ('revoked', 'email', $1, now(), now()),
            ('future', 'email', $1, now() + interval '1 day', NULL),
            ('sms', 'sms', $1, now(), NULL)`,
    [to]
  );
});

describe('fan consent at the last shared send boundary', () => {
  it('delivers only the confirmation request until that artist and email are confirmed', async () => {
    expect(
      await sendStreamEmail({
        ...release,
        fanArtistId: undefined,
        purpose: 'fan-subscription-verify',
        consent: { basis: 'auth-request' },
      })
    ).toMatchObject({ status: 'sent' });
    expect(await provider.sendEmail(message)).toMatchObject({
      status: 'skipped',
    });
    expect(await sendEmail(message)).toMatchObject({ success: false });
    expect(
      await sendStreamEmail({ ...release, purpose: 'release-day' })
    ).toMatchObject({ code: 'stream-closed' });
    for (const purpose of ['fan-subscription-confirmed', 'new-sender']) {
      expect(await sendStreamEmail({ ...release, purpose })).toMatchObject({
        code: purpose === 'new-sender' ? 'purpose-held' : 'fan-not-confirmed',
      });
    }
    expect(store.send).toHaveBeenCalledTimes(1);
    await client.query(`UPDATE notification_subscriptions SET confirmed_at = now()
      WHERE creator_profile_id = 'artist'`);
    expect(await provider.sendEmail(message)).toMatchObject({ status: 'sent' });
    expect(await sendEmail(message)).toMatchObject({ success: true });
    expect(store.send).toHaveBeenCalledTimes(3);
  });

  it('fails closed for absent, invalid, revoked and unreadable consent', async () => {
    for (const fanArtistId of [
      undefined,
      'missing',
      'revoked',
      'future',
      'sms',
    ]) {
      expect(
        await sendStreamEmail({
          ...release,
          fanArtistId,
        })
      ).toMatchObject({ code: 'fan-not-confirmed' });
    }
    expect(
      await sendStreamEmail({ ...release, fanArtistId: 'other', cc: [to] })
    ).toMatchObject({ code: 'fan-not-confirmed' });
    expect(
      await sendStreamEmail({
        ...release,
        fanArtistId: 'other',
        to: `another-${to}`,
      })
    ).toMatchObject({ code: 'fan-not-confirmed' });
    const db = store.db;
    try {
      store.db = null;
      expect(await sendStreamEmail(release)).toMatchObject({
        status: 'error',
        error: 'Unable to verify fan email consent',
      });
    } finally {
      store.db = db;
    }
    expect(store.send).not.toHaveBeenCalled();
  });

  it('preserves sign-in, promo and receipt delivery independently of artist subscriptions', async () => {
    for (const purpose of [
      'auth-otp',
      'promo-download-otp',
      'promo-download-delivery',
      'tip-thank-you',
    ]) {
      expect(
        await sendStreamEmail({
          ...release,
          fanArtistId: undefined,
          purpose,
          consent: { basis: 'account-transaction' },
        })
      ).toMatchObject({ status: 'sent' });
    }
    expect(store.send).toHaveBeenCalledTimes(4);
  });

  it('allows no new sender to import the raw transport or provider directly', () => {
    const bypasses = globSync(
      '{app,lib,components,scripts}/**/*.{ts,tsx,mts,js,mjs}',
      {
        withFileTypes: true,
        exclude: ['**/*.test.*', '**/node_modules/**'],
      }
    )
      .filter(entry => entry.isFile())
      .map(entry => relative('.', join(entry.parentPath, entry.name)))
      .filter(file =>
        /(?:\bfrom\s*|\b(?:import|require)\s*\(\s*)['"](?:resend|(?:[^'"]*\/)?(?:resend|cloudflare)-transport(?:\.js)?)['"]/.test(
          readFileSync(file, 'utf8')
        )
      );
    expect(bypasses.sort()).toEqual([
      'lib/email/gateway/cloudflare-transport.ts',
      'lib/email/gateway/core.ts',
      'lib/email/gateway/fallback-transport.ts',
      'lib/email/gateway/index.ts',
      'lib/email/gateway/resend-transport.ts',
    ]);
  });
});
