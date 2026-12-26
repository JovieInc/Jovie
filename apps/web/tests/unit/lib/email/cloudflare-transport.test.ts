/**
 * Cloudflare sends first and Resend is the backup. The rule under test: a
 * message goes to the second provider only when the first proved it did not
 * send, so nobody gets two sign-in codes.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  fetch: vi.fn(),
  resend: vi.fn(),
}));
vi.mock('@/lib/http/server-fetch', () => ({ serverFetch: h.fetch }));

const { cloudflareTransport } = await import(
  '@/lib/email/gateway/cloudflare-transport'
);
const { withBackup } = await import('@/lib/email/gateway/fallback-transport');

const email = {
  from: 'Jovie <notifications@send.jov.ie>',
  to: 'fan@example.com',
  cc: [],
  replyTo: 'tim@jov.ie',
  subject: 'Your code',
  text: '123456',
  html: '<p>123456</p>',
  headers: { 'List-Unsubscribe': '<https://jov.ie/u>' },
  tags: [{ name: 'stream', value: 'transactional' }],
  attachments: [],
  idempotencyKey: 'otp-1',
} as never;

let backupOn = true;
// The client's failure history is per token, so each test gets its own.
let tokens = 0;
const transport = withBackup(cloudflareTransport, {
  name: 'resend',
  configured: () => backupOn,
  send: h.resend,
});

const answer = (status: number, body: unknown) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
  });
const refusal = (status: number, code: string) =>
  answer(status, {
    success: false,
    errors: [{ code: null, message: `email.sending.error.${code}` }],
    result: null,
  });
const sent = (result: Record<string, unknown> = {}) =>
  answer(200, {
    success: true,
    errors: [],
    result: {
      message_id: '<cf_1@send.jov.ie>',
      delivered: [],
      queued: ['fan@example.com'],
      permanent_bounces: [],
      suppressed_recipients: [],
      ...result,
    },
  });
const socketError = (code: string) =>
  Object.assign(new TypeError('fetch failed'), { cause: { code } });

beforeEach(() => {
  vi.clearAllMocks();
  backupOn = true;
  tokens += 1;
  vi.stubEnv('CLOUDFLARE_EMAIL_API_TOKEN', `cf-token-${tokens}`);
  vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct');
  h.resend.mockResolvedValue({ ok: true, messageId: 're_1' });
});

describe('Cloudflare sending with Resend as backup', () => {
  it('sends through Cloudflare once and leaves the backup alone', async () => {
    h.fetch.mockResolvedValue(sent());
    await expect(transport.send(email)).resolves.toEqual({
      ok: true,
      messageId: '<cf_1@send.jov.ie>',
      provider: 'cloudflare',
    });
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.resend).not.toHaveBeenCalled();
    const [url, init] = h.fetch.mock.calls[0];
    expect(url).toBe(
      'https://api.cloudflare.com/client/v4/accounts/acct/email/sending/send'
    );
    expect(init.retry).toBeUndefined();
    expect(JSON.parse(init.body)).toEqual({
      from: { name: 'Jovie', address: 'notifications@send.jov.ie' },
      to: ['fan@example.com'],
      reply_to: 'tim@jov.ie',
      subject: 'Your code',
      text: '123456',
      html: '<p>123456</p>',
      headers: { 'List-Unsubscribe': '<https://jov.ie/u>' },
    });
  });

  it.each([
    ['sending is off', () => refusal(403, 'email.sending_disabled')],
    [
      'the domain is not set up',
      () => refusal(403, 'email.sender_not_configured'),
    ],
    ['the account is suspended', () => refusal(403, 'email.account_suspended')],
    ['the token is wrong', () => answer(401, { success: false, errors: [] })],
    ['the quota is used up', () => refusal(429, 'throttled')],
    ['Cloudflare reports its own fault', () => refusal(500, 'internal_server')],
  ])('uses the backup once when %s', async (_name, response) => {
    h.fetch.mockResolvedValue(response());
    await expect(transport.send(email)).resolves.toMatchObject({
      ok: true,
      messageId: 're_1',
      provider: 'resend',
      primaryError: expect.stringContaining('Cloudflare send failed'),
    });
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.resend).toHaveBeenCalledTimes(1);
  });

  it.each([
    'ECONNREFUSED',
    'ENOTFOUND',
    'EAI_AGAIN',
    'UND_ERR_CONNECT_TIMEOUT',
  ])('uses the backup when the connection never opened (%s)', async code => {
    h.fetch.mockRejectedValue(socketError(code));
    await expect(transport.send(email)).resolves.toMatchObject({
      ok: true,
      provider: 'resend',
    });
    expect(h.resend).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a timeout', () => Promise.reject(new Error('timed out'))],
    ['a dropped connection', () => Promise.reject(socketError('ECONNRESET'))],
    ['a gateway page', () => Promise.resolve(answer(502, '<html>'))],
  ])('never sends twice after %s', async (_name, outcome) => {
    h.fetch.mockImplementation(outcome);
    await expect(transport.send(email)).resolves.toMatchObject({
      ok: false,
      delivery: 'unknown',
      provider: 'cloudflare',
    });
    expect(h.resend).not.toHaveBeenCalled();
  });

  it.each([
    ['suppressed', () => refusal(400, 'email.recipient_suppressed')],
    ['invalid', () => refusal(400, 'email.invalid')],
    ['dropped', () => sent({ suppressed_recipients: ['Fan@example.com'] })],
    ['bounced', () => sent({ permanent_bounces: ['fan@example.com'] })],
  ])(
    'does not route a %s recipient around the refusal',
    async (_n, response) => {
      h.fetch.mockResolvedValue(response());
      await expect(transport.send(email)).resolves.toMatchObject({
        ok: false,
        delivery: 'refused',
      });
      expect(h.resend).not.toHaveBeenCalled();
    }
  );

  it('goes straight to the backup while Cloudflare keeps failing', async () => {
    h.fetch.mockImplementation(async () => refusal(500, 'internal_server'));
    for (let i = 0; i < 8; i += 1) {
      await expect(transport.send(email)).resolves.toMatchObject({
        ok: true,
        provider: 'resend',
      });
    }
    expect(h.fetch.mock.calls.length).toBeLessThan(8);
    expect(h.resend).toHaveBeenCalledTimes(8);
  });

  it('does not slow or divert a burst of healthy sends', async () => {
    h.fetch.mockImplementation(async () => sent());
    const results = await Promise.all(
      Array.from({ length: 40 }, () => transport.send(email))
    );
    expect(results.every(r => r.ok)).toBe(true);
    expect(h.fetch).toHaveBeenCalledTimes(40);
    expect(h.resend).not.toHaveBeenCalled();
  });

  it('reports both faults when both providers are down', async () => {
    h.fetch.mockResolvedValue(refusal(500, 'internal_server'));
    h.resend.mockResolvedValue({ ok: false, error: 'Resend is down' });
    await expect(transport.send(email)).resolves.toMatchObject({
      ok: false,
      provider: 'resend',
      error: 'Cloudflare send failed (500, internal_server); Resend is down',
    });
  });

  it('keeps the first error when there is no backup', async () => {
    backupOn = false;
    h.fetch.mockResolvedValue(refusal(429, 'throttled'));
    await expect(transport.send(email)).resolves.toMatchObject({
      ok: false,
      provider: 'cloudflare',
    });
    expect(h.resend).not.toHaveBeenCalled();
  });

  it.each(['CLOUDFLARE_EMAIL_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'])(
    'stays on Resend, unchanged, without %s',
    async key => {
      vi.stubEnv(key, '');
      expect(transport.name).toBe('resend');
      await expect(transport.send(email)).resolves.toEqual({
        ok: true,
        messageId: 're_1',
      });
      expect(h.fetch).not.toHaveBeenCalled();
      backupOn = false;
      expect(transport.configured()).toBe(false);
    }
  );
});
