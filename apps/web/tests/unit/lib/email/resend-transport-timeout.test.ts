import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const send = vi.fn();

vi.mock('resend', () => ({
  Resend: class {
    emails = { send };
  },
}));
vi.mock('@/lib/env-server', () => ({ env: { RESEND_API_KEY: 'test-key' } }));

const email = {
  from: 'Jovie <hi@jov.ie>',
  to: 'fan@example.com',
  cc: [],
  subject: 'Your code',
  text: '123456',
  headers: {},
  tags: [],
  attachments: [],
  idempotencyKey: 'otp-1',
} as never;

describe('Resend transport send budget', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    send.mockReset();
    // AbortSignal.timeout runs on a native timer; route it through the fake clock.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), ms);
      return controller.signal;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('reports a timeout instead of waiting on a hung Resend call', async () => {
    // Mirrors the SDK: an aborted fetch resolves as a generic error.
    send.mockImplementation(
      (_req: unknown, opts: { signal: AbortSignal }) =>
        new Promise(resolve => {
          opts.signal.onabort = () =>
            resolve({
              data: null,
              error: { message: 'Unable to fetch data.' },
            });
        })
    );
    const { resendTransport, RESEND_SEND_TIMEOUT_MS } = await import(
      '@/lib/email/gateway/resend-transport'
    );
    const result = resendTransport.send(email);
    await vi.advanceTimersByTimeAsync(RESEND_SEND_TIMEOUT_MS + 10);
    await expect(result).resolves.toEqual({
      ok: false,
      error: `Resend send timed out after ${RESEND_SEND_TIMEOUT_MS}ms`,
    });
    expect(send.mock.calls[0][1]).toMatchObject({ idempotencyKey: 'otp-1' });
  });

  it.each([400, 408, 409, 429, 500])(
    'only reports definitive rejections for status %i',
    async statusCode => {
      send.mockResolvedValue({
        error: { message: 'Request failed', statusCode },
      });
      const { resendTransport } = await import(
        '@/lib/email/gateway/resend-transport'
      );
      const result = await resendTransport.send(email);
      expect(!result.ok && result.delivery).toBe(
        [400, 429].includes(statusCode) ? 'refused' : undefined
      );
    }
  );
  it('keeps a fast send as sent', async () => {
    send.mockResolvedValue({ data: { id: 'msg_1' }, error: null });
    const { resendTransport } = await import(
      '@/lib/email/gateway/resend-transport'
    );
    await expect(resendTransport.send(email)).resolves.toEqual({
      ok: true,
      messageId: 'msg_1',
    });
  });
});
