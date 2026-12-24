import { describe, expect, it, vi } from 'vitest';
import {
  newInboxRunEmail,
  resolveInboxOtpConfig,
  waitForInboxOtp,
} from '../../e2e/utils/production-inbox-otp';

const config = {
  mailboxBase: 'signup@canary.example.com',
  checkUrl: 'https://otp.example.com/latest',
  token: 'test-token',
};
const email = 'signup+synthetic-canary-run111111@canary.example.com';
const requestedAtMs = 1_800_000_000_000;

function wait(responses: Response[], timeoutMs = 10_000) {
  let clock = requestedAtMs;
  const fetchImpl = vi.fn(async () => {
    const next = responses.shift();
    return next ?? new Response(null, { status: 404 });
  });
  const result = waitForInboxOtp({
    config,
    email,
    requestedAtMs,
    timeoutMs,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    now: () => clock,
    sleep: async ms => {
      clock += ms;
    },
  });
  return { result, fetchImpl };
}

describe('production inbox OTP', () => {
  it('names every missing setting and never falls back', () => {
    expect(resolveInboxOtpConfig({})).toEqual({
      missing: [
        'E2E_PROD_SIGNUP_EMAIL_BASE',
        'E2E_PROD_OTP_CHECK_URL',
        'E2E_PROD_OTP_CHECK_TOKEN',
      ],
    });
    expect(
      resolveInboxOtpConfig({
        E2E_PROD_SIGNUP_EMAIL_BASE: config.mailboxBase,
        E2E_PROD_OTP_CHECK_URL: config.checkUrl,
        E2E_PROD_OTP_CHECK_TOKEN: ' ',
        DATABASE_URL: 'postgres://ignored',
      })
    ).toEqual({ missing: ['E2E_PROD_OTP_CHECK_TOKEN'] });
  });

  it('refuses to send the token to a non-HTTPS or unexpected endpoint', () => {
    for (const url of [
      'http://otp.example.com/latest',
      'https://otp.example.com/other',
      'https://otp.example.com/latest?x=1',
    ]) {
      expect(() =>
        resolveInboxOtpConfig({
          E2E_PROD_SIGNUP_EMAIL_BASE: config.mailboxBase,
          E2E_PROD_OTP_CHECK_URL: url,
          E2E_PROD_OTP_CHECK_TOKEN: config.token,
        })
      ).toThrow('exact HTTPS /latest URL');
    }
  });

  it('mints a fresh tagged address per run', () => {
    expect(newInboxRunEmail(config.mailboxBase, 'Run-111111')).toBe(email);
    expect(() => newInboxRunEmail(config.mailboxBase, 'abc')).toThrow(
      'Run id cannot form'
    );
  });

  it('polls its own address and reports the delivery time', async () => {
    const { result, fetchImpl } = wait([
      new Response(null, { status: 404 }),
      Response.json({ otp: '123456', receivedAtMs: requestedAtMs + 2_400 }),
    ]);
    await expect(result).resolves.toEqual({ otp: '123456', deliveryMs: 2_400 });
    expect(fetchImpl).toHaveBeenLastCalledWith(
      config.checkUrl,
      expect.objectContaining({
        body: JSON.stringify({ email, sinceMs: requestedAtMs }),
      })
    );
  });

  it('fails on stale codes, rejected reads and undelivered mail', async () => {
    await expect(
      wait([Response.json({ otp: '123456', receivedAtMs: requestedAtMs - 1 })])
        .result
    ).rejects.toThrow('invalid or stale');
    await expect(
      wait([new Response(null, { status: 401 })]).result
    ).rejects.toThrow('HTTP 401');
    await expect(wait([]).result).rejects.toThrow('No sign-in email reached');
  });
});
