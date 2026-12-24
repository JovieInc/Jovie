import { describe, expect, it, vi } from 'vitest';
import {
  assertNewAccount,
  resolveInboxOtpConfig,
  waitForInboxOtp,
} from '../../e2e/utils/production-inbox-otp';

const config = {
  checkUrl: 'https://otp.example.com/latest',
  token: 'test-token',
};
const email = 'signup+synthetic-canary-pool001@canary.example.com';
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
  it('refuses missing settings and never falls back to the database', () => {
    for (const environment of [
      { DATABASE_URL: 'postgres://ignored' },
      {
        E2E_PROD_OTP_CHECK_URL: config.checkUrl,
        E2E_PROD_OTP_CHECK_TOKEN: ' ',
      },
    ]) {
      expect(() => resolveInboxOtpConfig(environment)).toThrow(
        'not configured'
      );
    }
  });

  it('refuses to send the token to a non-HTTPS or unexpected endpoint', () => {
    for (const url of [
      'http://otp.example.com/latest',
      'https://otp.example.com/other',
      'https://otp.example.com/latest?x=1',
    ]) {
      expect(() =>
        resolveInboxOtpConfig({
          E2E_PROD_OTP_CHECK_URL: url,
          E2E_PROD_OTP_CHECK_TOKEN: config.token,
        })
      ).toThrow('exact HTTPS /latest URL');
    }
  });

  it('accepts only the leased account, created after the request', () => {
    const session = (createdAt: unknown, address = email) => ({
      user: { email: address, createdAt },
    });
    const at = (ms: number) => new Date(requestedAtMs + ms).toISOString();
    const check = (value: unknown) => () =>
      assertNewAccount(value, { email, requestedAtMs });
    expect(check(session(at(5_000)))).not.toThrow();
    expect(check(session(at(-1)))).toThrow('existed before');
    expect(check(session(undefined))).toThrow('existed before');
    expect(check(session(at(5_000), 'someone@example.com'))).toThrow(
      'not the leased address'
    );
    expect(check(null)).toThrow('not the leased address');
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
