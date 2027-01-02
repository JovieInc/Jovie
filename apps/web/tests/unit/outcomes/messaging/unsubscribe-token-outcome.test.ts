// @vitest-environment node
/**
 * Outcome (JOV-18233, privacy P0): an unsubscribe link works only with a valid
 * token for that person. A missing, forged or altered token changes nothing;
 * a valid one unsubscribes exactly that person, and that address then gets no
 * more email.
 *
 * Real Postgres (PGlite with every production migration). Each route is
 * called as the email client would call it, and the result is read back from
 * the database and from the outbound email provider seam (captured).
 */
import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { NextRequest } from 'next/server';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const h = vi.hoisted(() => ({ db: null as unknown }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  get db() {
    return h.db;
  },
}));
vi.mock('@/lib/notifications/preferences', () => ({
  getNotificationPreferences: async () => ({
    channels: { email: true, sms: true, push: false },
    dismissedNotificationIds: [],
    marketingEmails: true,
  }),
  markNotificationDismissed: async () => undefined,
}));

import { GET as audienceGet } from '@/app/api/audience/unsubscribe/route';
import { POST as oneClickPost } from '@/app/api/notifications/unsubscribe/one-click/route';
import {
  GET as recoveryGet,
  POST as recoveryPost,
} from '@/app/api/unsubscribe/recovery/route';
import * as suppressionSchema from '@/lib/db/schema/suppression';
import { signOneClickUnsubscribeToken } from '@/lib/email/one-click-unsubscribe-token';
import { generateUnsubscribeToken } from '@/lib/email/unsubscribe-token';
import {
  sendNotification,
  setEmailProvider,
} from '@/lib/notifications/service';
import {
  createMigratedPglite,
  insertRow,
} from '../../../helpers/ledger-race-pglite';

let client: PGlite;
const sentTo: string[] = [];
let seq = 0;
const nextEmail = () =>
  `fan${++seq}-${crypto.randomUUID().slice(0, 6)}@example.com`;

/** Two ways to forge a token from a real one: flip the MAC, or swap the payload. */
function forgeries(token: string, otherPayload: string): string[] {
  const [payload, mac] = token.split('.');
  const last = mac.at(-1) === '0' ? '1' : '0';
  return [
    `${payload}.${mac.slice(0, -1)}${last}`,
    `${Buffer.from(otherPayload).toString('base64url')}.${mac}`,
    `${payload}.`,
    payload,
    'not-a-token',
  ];
}

async function emailReaches(address: string): Promise<boolean> {
  sentTo.length = 0;
  await sendNotification(
    {
      id: `n-${crypto.randomUUID()}`,
      channels: ['email'],
      category: 'transactional',
      emailRoute: {
        stream: 'transactional',
        purpose: 'outcome-test',
        consent: 'account-transaction',
      },
      subject: 'Hello',
      text: 'Hello',
    } as never,
    { email: address } as never
  );
  return sentTo.includes(address);
}

async function suppressionCount(): Promise<number> {
  const { rows } = await client.query<{ n: number }>(
    'select count(*)::int as n from email_suppressions'
  );
  return rows[0].n;
}

const req = (url: string, method = 'GET') =>
  new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: method === 'POST' ? 'List-Unsubscribe=One-Click' : undefined,
  });

beforeAll(async () => {
  const migrated = await createMigratedPglite();
  client = migrated.client;
  // isEmailSuppressed reads through drizzle's relational query API.
  h.db = drizzle(client, { schema: suppressionSchema });
}, 60_000);
afterAll(async () => {
  await client?.close();
});
beforeEach(() => {
  process.env.RESEND_API_KEY = 're_outcome_test_key';
  setEmailProvider({
    sendEmail: async ({ to }: { to: string }) => {
      sentTo.push(to);
      return { channel: 'email', status: 'sent', detail: `msg-${to}` };
    },
  } as never);
});

describe('signup-recovery unsubscribe link (/api/unsubscribe/recovery)', () => {
  const url = (token?: string) =>
    `https://jov.ie/api/unsubscribe/recovery${token === undefined ? '' : `?token=${encodeURIComponent(token)}`}`;

  it('a valid link, once submitted, stops email to exactly that address', async () => {
    const me = nextEmail();
    const other = nextEmail();
    const token = generateUnsubscribeToken(me)!;
    expect(await emailReaches(me)).toBe(true);

    // Opening the link (or a mail scanner prefetching it) changes nothing.
    expect((await recoveryGet(req(url(token)))).status).toBe(200);
    expect(await emailReaches(me)).toBe(true);

    expect((await recoveryPost(req(url(token), 'POST'))).status).toBe(200);
    expect(await emailReaches(me)).toBe(false);
    expect(await emailReaches(other)).toBe(true);
  });

  it('a missing, forged or altered token is refused and suppresses nobody', async () => {
    const me = nextEmail();
    const victim = nextEmail();
    const before = await suppressionCount();
    const bad = [
      undefined,
      '',
      ...forgeries(generateUnsubscribeToken(me)!, victim),
    ];
    for (const token of bad) {
      expect((await recoveryPost(req(url(token), 'POST'))).status).toBe(400);
      expect((await recoveryGet(req(url(token)))).status).toBe(400);
    }
    expect(await suppressionCount()).toBe(before);
    expect(await emailReaches(me)).toBe(true);
    expect(await emailReaches(victim)).toBe(true);
  });
});

describe('one-click artist alert unsubscribe (RFC 8058)', () => {
  const url = (token?: string) =>
    `https://jov.ie/api/notifications/unsubscribe/one-click${token === undefined ? '' : `?token=${encodeURIComponent(token)}`}`;

  async function subscription(email: string) {
    const id = crypto.randomUUID();
    await insertRow(client, 'notification_subscriptions', {
      id,
      creator_profile_id: crypto.randomUUID(),
      channel: 'email',
      email,
      confirmed_at: new Date().toISOString(),
    });
    return id;
  }
  async function unsubscribed(id: string) {
    const { rows } = await client.query<{ unsubscribed_at: Date | null }>(
      'select unsubscribed_at from notification_subscriptions where id = $1',
      [id]
    );
    return rows[0].unsubscribed_at !== null;
  }

  it('a valid token unsubscribes exactly that subscription', async () => {
    const email = nextEmail();
    const mine = await subscription(email);
    const sameFanOtherArtist = await subscription(email);
    const otherFan = await subscription(nextEmail());

    const response = await oneClickPost(
      req(url(signOneClickUnsubscribeToken(mine, email)!), 'POST')
    );
    expect(response.status).toBe(200);
    expect(await unsubscribed(mine)).toBe(true);
    expect(await unsubscribed(sameFanOtherArtist)).toBe(false);
    expect(await unsubscribed(otherFan)).toBe(false);
  });

  it('a missing, forged, altered or mismatched token changes nothing', async () => {
    const email = nextEmail();
    const target = await subscription(email);
    const victimEmail = nextEmail();
    const victim = await subscription(victimEmail);
    const real = signOneClickUnsubscribeToken(target, email)!;
    const bad = [
      undefined,
      '',
      ...forgeries(real, `${victim}:${victimEmail}`),
      // Correctly signed, but for an address that does not own the row.
      signOneClickUnsubscribeToken(victim, email)!,
    ];
    for (const token of bad) {
      const response = await oneClickPost(req(url(token), 'POST'));
      expect([200, 400]).toContain(response.status);
    }
    expect(await unsubscribed(target)).toBe(false);
    expect(await unsubscribed(victim)).toBe(false);
  });
});

describe('tip thank-you unsubscribe (/api/audience/unsubscribe)', () => {
  const url = (token?: string) =>
    `https://jov.ie/api/audience/unsubscribe${token === undefined ? '' : `?token=${encodeURIComponent(token)}`}`;

  async function tipper(email: string) {
    const id = crypto.randomUUID();
    await insertRow(client, 'tip_audience', {
      id,
      profile_id: crypto.randomUUID(),
      email,
      unsubscribed: false,
    });
    return id;
  }
  async function unsubscribed(id: string) {
    const { rows } = await client.query<{ unsubscribed: boolean }>(
      'select unsubscribed from tip_audience where id = $1',
      [id]
    );
    return rows[0].unsubscribed;
  }

  it('a valid token unsubscribes that tipper everywhere, and no one else', async () => {
    const email = nextEmail();
    const a = await tipper(email);
    const b = await tipper(email);
    const other = await tipper(nextEmail());
    const response = await audienceGet(
      req(url(generateUnsubscribeToken(email)!))
    );
    expect(response.status).toBe(200);
    expect(await unsubscribed(a)).toBe(true);
    expect(await unsubscribed(b)).toBe(true);
    expect(await unsubscribed(other)).toBe(false);
  });

  it('a missing, forged or altered token changes nothing', async () => {
    const email = nextEmail();
    const victimEmail = nextEmail();
    const mine = await tipper(email);
    const victim = await tipper(victimEmail);
    const bad = [
      undefined,
      '',
      ...forgeries(generateUnsubscribeToken(email)!, victimEmail),
    ];
    for (const token of bad) {
      expect((await audienceGet(req(url(token)))).status).toBe(400);
    }
    expect(await unsubscribed(mine)).toBe(false);
    expect(await unsubscribed(victim)).toBe(false);
  });
});

describe('a suppressed or bounced address never gets email', () => {
  it('hard bounce, spam complaint and user request all block the next send', async () => {
    const { addSuppression } = await import('@/lib/notifications/suppression');
    for (const reason of [
      'hard_bounce',
      'spam_complaint',
      'user_request',
    ] as const) {
      const address = nextEmail();
      expect(await emailReaches(address)).toBe(true);
      await addSuppression(address, reason, 'outcome-test');
      expect(await emailReaches(address)).toBe(false);
      expect(await emailReaches(address.toUpperCase())).toBe(false);
    }
  });

  it('an expired suppression no longer blocks, a future one still does', async () => {
    const { addSuppression } = await import('@/lib/notifications/suppression');
    const expired = nextEmail();
    const active = nextEmail();
    await addSuppression(expired, 'soft_bounce', 'outcome-test', {
      expiresAt: new Date(Date.now() - 60_000),
    });
    await addSuppression(active, 'soft_bounce', 'outcome-test', {
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    expect(await emailReaches(expired)).toBe(true);
    expect(await emailReaches(active)).toBe(false);
  });
});
