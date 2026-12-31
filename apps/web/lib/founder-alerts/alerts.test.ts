import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { customerVoiceSignatureHeaders } from '../customer-voice/signature';
import { getFounderAlertEmail } from '../email/templates/founder-alert';
import { memoryRecordBackend } from '../ovie/mcp/store';
import { quiet, schema } from './contract';
import {
  checkoutAlert,
  founderAlertsJob,
  raiseFounderAlert,
  SIGNUP_WAIT_MS,
} from './server';
import { billingAlert, subscriptionAlert } from './stripe';

const h = vi.hoisted(() => ({
  tasks: [] as (() => Promise<unknown>)[],
  fetch: vi.fn(),
  push: vi.fn(),
  critical: vi.fn(),
  warning: vi.fn(),
  email: vi.fn(),
  address: vi.fn(),
  lookup: vi.fn(),
  closed: vi.fn(),
  candidates: vi.fn(),
  records: new Map<string, unknown>(),
}));
vi.mock('../customer-voice/after-response', () => ({
  runAfterResponse: (task: () => Promise<unknown>) => h.tasks.push(task),
}));
vi.mock('../error-tracking', () => ({
  captureCriticalError: h.critical,
  captureWarning: h.warning,
}));
vi.mock('../email/gateway', () => ({ sendStreamEmail: h.email }));
vi.mock('../actions/fleet/summer-transport', () => ({
  postCustomerEventToSummer: (path: string, body: string, headers: object) =>
    h.fetch(path, { method: 'POST', body, headers }),
}));
vi.mock('../notifications/push', () => ({ sendPushNotification: h.push }));
vi.mock('../env-server', () => ({
  env: { OVIE_SUMMER_FOUNDER_APP_USER_ID: 'operator' },
}));
vi.mock('./data', () => ({
  accountFor: h.lookup,
  closedAccountIsInternal: h.closed,
  founderEmail: h.address,
  stuckCandidates: h.candidates,
  pending: async () =>
    [...h.records.values()].filter(
      v => (v as { state: string }).state === 'queued'
    ),
}));
const store = memoryRecordBackend({ records: h.records });
vi.mock('../db/ovie-operating-rows', () => ({
  get operatingRows() {
    return store;
  },
}));
const now = new Date('2026-06-01T19:00Z');
const secret = 'x'.repeat(32);
const input = {
  kind: 'payment_failed',
  eventKey: 'inv',
  account: { id: '1' },
  occurredAt: now,
} as const;
const flush = async () => {
  while (h.tasks.length) await h.tasks.shift()?.();
};
const tick = async () => {
  vi.setSystemTime(Date.now() + 121000);
  await founderAlertsJob();
  await flush();
};
const bodies = () => h.fetch.mock.calls.map(([, o]) => JSON.parse(o.body));
beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.stubEnv('SUMMER_CUSTOMER_VOICE_SIGNATURE_SECRET', secret);
  h.records.clear();
  h.tasks.length = 0;
  vi.resetAllMocks();
  h.lookup.mockResolvedValue({ email: null, createdAt: now });
  h.candidates.mockResolvedValue([]);
  h.fetch.mockImplementation(async () =>
    Response.json({ ok: true, result: { status: 'texted' } }, { status: 202 })
  );
  h.push.mockResolvedValue({ status: 'sent' });
  h.address.mockResolvedValue('operator@fixture.dev');
  h.email.mockResolvedValue({ status: 'sent' });
  await founderAlertsJob();
  await flush();
  expect(h.fetch).not.toHaveBeenCalled();
  expect(h.push).toHaveBeenCalled();
  h.push.mockClear();
  h.warning.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
it('signs the exact JSON once under its own domain and preserves the old bytes', async () => {
  raiseFounderAlert(input);
  raiseFounderAlert(input);
  expect(h.fetch).not.toHaveBeenCalled();
  await flush();
  await tick();
  expect(h.fetch).toHaveBeenCalledTimes(1);
  const [path, { body, headers }] = h.fetch.mock.calls[0];
  expect(path).toBe('/ovie/v1/customer-voice/alerts');
  expect(JSON.parse(body)).toEqual({
    schema: 'jovie.founder-alert/v1',
    id: createHash('sha256').update('payment_failed:inv').digest('hex'),
    kind: input.kind,
    occurredAt: now.toISOString(),
    headline: 'Payment failed: Someone new',
    lines: [],
  });
  const signature = (domain: string) =>
    'sha256=' +
    createHmac('sha256', secret)
      .update(domain + '\0' + body)
      .digest('hex');
  const header = 'x-jovie-customer-voice-signature';
  expect(headers[header]).toBe(signature(schema));
  expect(customerVoiceSignatureHeaders(body, secret)[header]).toBe(
    signature('jovie.customer-voice/v1')
  );
});
it.each(['internal', 'canary', 'test', 'agent'])(
  'checks %s again before sending',
  async accountClass => {
    h.lookup.mockResolvedValue({ email: null, accountClass });
    raiseFounderAlert(input);
    await flush();
    expect(h.fetch).not.toHaveBeenCalled();
  }
);
it('skips synthetic email tags, preview and test payments', async () => {
  for (const tag of ['prodcert', 'canary'])
    raiseFounderAlert({
      ...input,
      account: { id: '1', email: ['x+' + tag, 'fixture.dev'].join('@') },
    });
  billingAlert({
    livemode: false,
    type: 'invoice.payment_failed',
    data: { object: { id: '1' } },
  } as never);
  vi.stubEnv('VERCEL_ENV', 'preview');
  raiseFounderAlert(input);
  await founderAlertsJob();
  await flush();
  expect(h.tasks).toHaveLength(0);
  expect(h.fetch).not.toHaveBeenCalled();
});
it.each([
  '2026-03-08T09:59Z',
  '2026-03-08T10:01Z',
  '2026-11-01T08:59Z',
  '2026-11-01T09:01Z',
])('holds across %s', date => expect(quiet(new Date(date))).toBe(true));
it('keeps the first "Alerts are on" for the morning after a night release', async () => {
  h.records.clear();
  vi.setSystemTime(new Date('2026-06-02T10:00Z'));
  await founderAlertsJob();
  await tick();
  expect(h.fetch).not.toHaveBeenCalled();
  vi.setSystemTime(new Date('2026-06-02T15:00Z'));
  await founderAlertsJob();
  await tick();
  expect(h.fetch).not.toHaveBeenCalled();
  expect(h.push).toHaveBeenCalled();
});
it.each([1, 7])('releases %i held events once at eight', async count => {
  vi.setSystemTime(new Date('2026-06-02T05:00Z'));
  for (let i = 0; i < count; i++)
    raiseFounderAlert({
      ...input,
      kind: 'paid',
      eventKey: String(i),
      occurredAt: new Date(),
    });
  await flush();
  await tick();
  expect(h.fetch).not.toHaveBeenCalled();
  vi.setSystemTime(new Date('2026-06-02T15:00Z'));
  await founderAlertsJob();
  await tick();
  if (count === 1) expect(bodies().map(b => b.kind)).toEqual(['paid']);
  else {
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.push).toHaveBeenCalled();
  }
});
const refuse = () =>
  h.fetch.mockImplementation(async () =>
    Response.json({ ok: false }, { status: 502 })
  );
it('uses the phone alert at once when the text is refused, and no email', async () => {
  refuse();
  raiseFounderAlert(input);
  await flush();
  expect(h.push).toHaveBeenCalledTimes(1);
  expect(h.push.mock.calls[0][1]).toEqual({ userId: 'operator' });
  expect(h.warning.mock.calls[0][2]).toEqual({
    kind: input.kind,
    by: 'push',
    why: 'text: refused 502',
  });
  await tick();
  expect(h.fetch).toHaveBeenCalledTimes(1);
  expect(h.push).toHaveBeenCalledTimes(1);
  expect(h.email).not.toHaveBeenCalled();
});
it('asks Summer once more before any backup when it gave no answer', async () => {
  h.fetch.mockRejectedValue(new Error('timeout'));
  raiseFounderAlert(input);
  await flush();
  expect(h.push).not.toHaveBeenCalled();
  await tick();
  await tick();
  expect(h.fetch).toHaveBeenCalledTimes(2);
  expect(h.push).toHaveBeenCalledTimes(1);
});
it('emails him once when the text and the phone alert both fail', async () => {
  refuse();
  h.push.mockResolvedValue({
    status: 'skipped',
    detail: 'No active iOS device',
  });
  raiseFounderAlert(input);
  raiseFounderAlert(input);
  await flush();
  await tick();
  await tick();
  expect(h.email).toHaveBeenCalledTimes(1);
  const id = createHash('sha256').update('payment_failed:inv').digest('hex');
  expect(h.email.mock.calls[0][0]).toMatchObject({
    stream: 'transactional',
    purpose: 'founder-alert',
    to: 'operator@fixture.dev',
    idempotencyKey: 'founder-alert:' + id,
    subject: 'Payment failed: Someone new',
  });
  expect(h.critical).not.toHaveBeenCalled();
  expect(h.warning.mock.calls[0][2]).toEqual({
    kind: input.kind,
    by: 'email',
    why: 'text: refused 502; push: No active iOS device',
  });
});
it.each([
  [
    'the gateway holds it',
    () => h.email.mockResolvedValue({ status: 'skipped', code: 'suppressed' }),
    'email: suppressed',
  ],
  [
    'the gateway throws',
    () => h.email.mockRejectedValue(new Error('x@y.dev')),
    'email: error',
  ],
  [
    'no address is on file',
    () => h.address.mockResolvedValue(null),
    'email: no address',
  ],
])(
  'counts as failed only once every way failed six times: %s',
  async (_, arrange, last) => {
    refuse();
    h.push.mockRejectedValue(new Error('secret'));
    arrange();
    raiseFounderAlert(input);
    await flush();
    for (let i = 0; i < 4; i++) await tick();
    expect(h.critical).not.toHaveBeenCalled();
    for (let i = 0; i < 3; i++) await tick();
    expect(h.critical).toHaveBeenCalledTimes(1);
    expect(h.critical.mock.calls[0][2]).toEqual({
      id: expect.any(String),
      kind: input.kind,
      why: 'push: error; ' + last,
    });
    expect(h.fetch).toHaveBeenCalledTimes(2);
  }
);
it('keeps trying the backups, and stops at the first one that lands', async () => {
  refuse();
  h.push.mockResolvedValue({ status: 'error' });
  h.email.mockResolvedValueOnce({ status: 'error', error: 'down' });
  raiseFounderAlert(input);
  await flush();
  await tick();
  await tick();
  expect(h.email).toHaveBeenCalledTimes(2);
  expect(new Set(h.email.mock.calls.map(([m]) => m.idempotencyKey)).size).toBe(
    1
  );
  expect(h.critical).not.toHaveBeenCalled();
});
it('isolates database failures from auth and billing', async () => {
  const spy = vi.spyOn(store, 'setIfAbsent').mockRejectedValue(new Error());
  raiseFounderAlert(input);
  raiseFounderAlert({ ...input, kind: 'signup' });
  await flush();
  spy.mockRestore();
  expect(h.critical).toHaveBeenCalledTimes(2);
});
it('deduplicates first activation, ignores renewals and remembers scheduled cancellation', async () => {
  const subscription = {
    id: 'sub',
    status: 'active',
    livemode: true,
    items: {
      data: [
        {
          price: { unit_amount: 321, currency: 'usd' },
          current_period_end: 42,
        },
      ],
    },
  };
  for (const eventName of [
    'customer.subscription.created',
    'customer.subscription.updated',
    'checkout.session.completed',
  ]) {
    subscriptionAlert({
      eventName,
      subscription,
      appUserId: '1',
      plan: 'pro',
      priorSubscriptionStatus: 'incomplete',
      stripeEventTimestamp: now,
    } as never);
  }
  await flush();
  for (const type of [
    'customer.subscription.updated',
    'customer.subscription.deleted',
  ]) {
    billingAlert({
      type,
      livemode: true,
      created: now.getTime() / 1000,
      data: {
        object: {
          ...subscription,
          cancel_at_period_end: true,
          customer: 'cus',
        },
        previous_attributes: { cancel_at_period_end: false },
      },
    } as never);
    await flush();
  }
  expect(bodies().map(b => b.kind)).toEqual(['paid', 'cancelled']);
  expect(bodies()[0].headline).toContain('$3.21');
});
it('rechecks completion and dedupes stuck steps', async () => {
  h.candidates.mockResolvedValue([
    { id: '1', step: 'claim', at: now.getTime() },
    { id: '2', step: 'checkout', at: now.getTime() },
    { id: '3', step: 'claim', at: now.getTime() },
  ]);
  h.lookup.mockImplementation(async ({ id }) => ({
    email: null,
    paid: id === '2',
    claimed: id === '3',
    createdAt: now,
  }));
  vi.setSystemTime(now.getTime() + 46 * 60000);
  await tick();
  await tick();
  expect(h.fetch).not.toHaveBeenCalled();
  expect(h.push).toHaveBeenCalled();
});

it('refreshes classification after signup without delaying the caller', async () => {
  raiseFounderAlert({ ...input, kind: 'signup', eventKey: '1' });
  const work = flush();
  await vi.advanceTimersByTimeAsync(SIGNUP_WAIT_MS - 1000);
  expect(h.lookup).not.toHaveBeenCalled();
  h.lookup.mockResolvedValue({ email: null, accountClass: 'canary' });
  await vi.advanceTimersByTimeAsync(1000);
  await work;
  expect(h.fetch).not.toHaveBeenCalled();
});
it.each([
  [false, ['Cancelled: Unknown account']],
  [true, []],
])(
  'tells him about a deleted account, unless it was ours: %s',
  async (internal, sent) => {
    h.lookup.mockResolvedValue(null);
    h.closed.mockResolvedValue(internal);
    raiseFounderAlert({ ...input, kind: 'cancelled' });
    await flush();
    for (let i = 0; i < 7; i++) await tick();
    expect(bodies().map(b => b.headline)).toEqual(sent);
    expect(h.critical).not.toHaveBeenCalled();
  }
);
it('honors replay, even with competing cron retries', async () => {
  h.fetch
    .mockRejectedValueOnce(new Error())
    .mockResolvedValue(
      Response.json({ ok: true, result: { status: 'replay' } }, { status: 202 })
    );
  raiseFounderAlert(input);
  await flush();
  vi.setSystemTime(Date.now() + 121000);
  await Promise.all([founderAlertsJob(), founderAlertsJob()]);
  expect(h.fetch).toHaveBeenCalledTimes(2);
  expect(h.push).not.toHaveBeenCalled();
});
it('only tracks checkout for new production signups', async () => {
  checkoutAlert('1', false);
  await flush();
  expect(h.fetch).not.toHaveBeenCalled();
  raiseFounderAlert({ ...input, kind: 'signup', eventKey: '1' });
  const work = flush();
  await vi.advanceTimersByTimeAsync(SIGNUP_WAIT_MS);
  await work;
  checkoutAlert('1', true);
  checkoutAlert('1', false);
  checkoutAlert('1', false);
  await flush();
  expect(h.fetch).not.toHaveBeenCalled();
  expect(h.push).toHaveBeenCalled();
});
it('delivers urgent billing events at night and distinguishes refund failures', async () => {
  vi.setSystemTime(new Date('2026-06-02T07:00Z'));
  for (const type of [
    'charge.dispute.created',
    'invoice.payment_failed',
    'invoice.payment_failed',
    'refund.failed',
    'charge.refunded',
  ]) {
    billingAlert({
      type,
      livemode: true,
      id: type,
      created: Date.now() / 1000,
      data: {
        object: {
          id: type,
          charge: 'ch',
          customer: 'cus',
          currency: 'usd',
          amount: 123,
          amount_refunded: 123,
          next_payment_attempt: Date.now() / 1000 + 86400,
        },
      },
    } as never);
  }
  await flush();
  expect(bodies().map(b => b.kind)).toEqual(['dispute', 'payment_failed']);
  vi.setSystemTime(new Date('2026-06-02T15:00Z'));
  await founderAlertsJob();
  expect(h.fetch).toHaveBeenCalledTimes(2);
  expect(h.push).toHaveBeenCalled();
});

it('texts a signup before the auth route is stopped', () => {
  const { functions } = JSON.parse(
    readFileSync(new URL('../../../../vercel.json', import.meta.url), 'utf8')
  );
  const limit = functions['app/api/**/*'].maxDuration * 1000;
  // One text may take 10 seconds; leave 5 for sign-up itself.
  expect(SIGNUP_WAIT_MS + 10000 + 5000).toBeLessThanOrEqual(limit);
});

it('says what happened first, escapes names and explains why it is an email', () => {
  const email = getFounderAlertEmail({
    headline: 'New sign-up: Nora <b>Vale</b>',
    lines: ['Artist on Spotify, 1,204 followers'],
  });
  expect(email.subject).toBe('New sign-up: Nora <b>Vale</b>');
  expect(email.html).toContain('Nora &lt;b&gt;Vale&lt;/b&gt;');
  expect(email.html).not.toContain('<b>Vale');
  for (const part of [email.html, email.text]) {
    expect(part).toContain('1,204 followers');
    expect(part).toContain('so this came by email');
  }
});
