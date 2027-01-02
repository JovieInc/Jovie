// @vitest-environment node
/**
 * Outcome (JOV-18233, privacy P0): texting STOP, or any carrier stop word the
 * parser supports, opts the number out, and no later text goes to it.
 *
 * Real Postgres (PGlite with every production migration). The Twilio webhook
 * is called with a correctly signed form body, exactly as Twilio would, and
 * the result is read back from notification_contacts, notification_subscriptions
 * and from the outbound SMS provider seam (captured, never sent).
 */
import { createHmac } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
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

const h = vi.hoisted(() => ({
  db: null as unknown,
  sent: [] as Array<{ to: string; body: string }>,
  afterTasks: [] as Array<() => unknown>,
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  get db() {
    return h.db;
  },
}));
vi.mock('@/lib/next/schedule-after', () => ({
  scheduleAfter: (task: () => unknown) => {
    h.afterTasks.push(task);
    return true;
  },
}));
// The provider seam: every outbound text is captured here instead of Twilio.
vi.mock('@/lib/notifications/providers/sms/outbound-sms', () => ({
  sendOutboundSms: async (params: { to: string; body: string }) => {
    h.sent.push(params);
    return { success: true, providerMessageId: `SM${h.sent.length}` };
  },
  sendOutboundSmsBestEffort: async (params: { to: string; body: string }) => {
    h.sent.push(params);
  },
}));
vi.mock('@/lib/notifications/preferences', () => ({
  getNotificationPreferences: async () => ({
    channels: { email: true, sms: true, push: false },
    dismissedNotificationIds: [],
  }),
  markNotificationDismissed: async () => undefined,
}));

import { POST } from '@/app/api/webhooks/sms/route';
import { sendNotification } from '@/lib/notifications/service';
import {
  createMigratedPglite,
  insertRow,
} from '../../../helpers/ledger-race-pglite';

const AUTH_TOKEN = 'outcome-test-twilio-token';
const WEBHOOK_URL = 'https://jov.ie/api/webhooks/sms';
let client: PGlite;
let sid = 0;

function sign(url: string, params: URLSearchParams, token = AUTH_TOKEN) {
  const keys = [...new Set(params.keys())].sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0
  );
  let signed = url;
  for (const key of keys) for (const v of params.getAll(key)) signed += key + v;
  return createHmac('sha1', token).update(signed, 'utf8').digest('base64');
}

async function inbound(from: string, body: string, token = AUTH_TOKEN) {
  const params = new URLSearchParams({
    MessageSid: `SMoutcome${++sid}`,
    From: from,
    To: '+15550000000',
    Body: body,
  });
  const response = await POST(
    new NextRequest(WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'x-twilio-signature': sign(WEBHOOK_URL, params, token),
      },
      body: params.toString(),
    })
  );
  for (const task of h.afterTasks.splice(0)) await task();
  return response;
}

async function subscribe(phone: string, channel: 'sms' | 'email') {
  const id = crypto.randomUUID();
  await insertRow(client, 'notification_subscriptions', {
    id,
    creator_profile_id: crypto.randomUUID(),
    channel,
    phone,
    email: channel === 'email' ? `fan-${id}@example.com` : null,
  });
  return id;
}

async function unsubscribedAt(id: string) {
  const { rows } = await client.query<{ unsubscribed_at: Date | null }>(
    'select unsubscribed_at from notification_subscriptions where id = $1',
    [id]
  );
  return rows[0]?.unsubscribed_at ?? null;
}

async function smsStatus(phone: string) {
  const { rows } = await client.query<{ sms_status: string }>(
    'select sms_status from notification_contacts where phone = $1',
    [phone]
  );
  return rows[0]?.sms_status ?? null;
}

async function releaseText(phone: string) {
  h.sent.length = 0;
  const result = await sendNotification(
    {
      id: `release-${phone}`,
      channels: ['sms'],
      text: 'New release out now',
    } as never,
    { phone } as never
  );
  return { result, sentTo: h.sent.map(s => s.to) };
}

let phoneSeq = 2_000_000;
const nextPhone = () => `+1415${String(++phoneSeq).padStart(7, '0')}`;

beforeAll(async () => {
  const migrated = await createMigratedPglite();
  client = migrated.client;
  h.db = migrated.db;
}, 60_000);
afterAll(async () => {
  await client?.close();
});
beforeEach(() => {
  process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
  h.sent.length = 0;
});

describe('texting STOP opts the number out of every later text', () => {
  it.each([
    'STOP',
    'stop',
    'Stop please',
    'STOPALL',
    'UNSUBSCRIBE',
    'cancel',
    'END',
    'quit',
  ])(
    '"%s" stops the number and the next release text is refused',
    async word => {
      const phone = nextPhone();
      const smsSub = await subscribe(phone, 'sms');
      const emailSub = await subscribe(phone, 'email');

      expect((await releaseText(phone)).sentTo).toEqual([phone]);

      const response = await inbound(phone, word);
      expect(response.status).toBe(200);
      expect(await smsStatus(phone)).toBe('stopped');
      expect(await unsubscribedAt(smsSub)).toBeInstanceOf(Date);
      // STOP is an SMS opt-out; the same number's email subscription keeps going.
      expect(await unsubscribedAt(emailSub)).toBeNull();

      const after = await releaseText(phone);
      expect(after.sentTo).toEqual([]);
      expect(after.result.delivered).toEqual([]);
    }
  );

  it('a normal reply is not an opt-out: the number keeps getting texts', async () => {
    const phone = nextPhone();
    const smsSub = await subscribe(phone, 'sms');
    for (const word of ['Thanks!', 'STOPPED by the show', 'nonstop']) {
      await inbound(phone, word);
    }
    expect(await smsStatus(phone)).toBeNull();
    expect(await unsubscribedAt(smsSub)).toBeNull();
    expect((await releaseText(phone)).sentTo).toEqual([phone]);
  });

  it('a forged STOP (bad signature) is refused and opts nobody out', async () => {
    const phone = nextPhone();
    const smsSub = await subscribe(phone, 'sms');
    const response = await inbound(phone, 'STOP', 'wrong-token');
    expect(response.status).toBe(401);
    expect(await smsStatus(phone)).toBeNull();
    expect(await unsubscribedAt(smsSub)).toBeNull();
    expect((await releaseText(phone)).sentTo).toEqual([phone]);
  });

  it('STOP only opts out the number that sent it', async () => {
    const stopper = nextPhone();
    const bystander = nextPhone();
    const bystanderSub = await subscribe(bystander, 'sms');
    await subscribe(stopper, 'sms');
    await inbound(stopper, 'STOP');
    expect(await unsubscribedAt(bystanderSub)).toBeNull();
    expect((await releaseText(bystander)).sentTo).toEqual([bystander]);
    expect((await releaseText(stopper)).sentTo).toEqual([]);
  });

  it('START after STOP lets texts through again', async () => {
    const phone = nextPhone();
    await inbound(phone, 'STOP');
    expect((await releaseText(phone)).sentTo).toEqual([]);
    await inbound(phone, 'START');
    expect(await smsStatus(phone)).toBe('active');
    expect((await releaseText(phone)).sentTo).toEqual([phone]);
  });
});
