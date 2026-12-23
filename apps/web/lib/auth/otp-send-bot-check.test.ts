import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  configured: vi.fn(() => true),
  verify: vi.fn(),
  track: vi.fn(async () => ({ ok: true })),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/turnstile/verify', async () => {
  const actual = await vi.importActual<object>('@/lib/turnstile/verify');
  return {
    ...actual,
    isTurnstileConfigured: mocks.configured,
    verifyTurnstileToken: mocks.verify,
  };
});
vi.mock('@/lib/turnstile/onboarding-bot-check.server', () => ({
  classifyBotCheckClient: (ua: string | null) =>
    ua ? 'mac_chromium' : 'unknown',
}));
vi.mock('@/lib/server-analytics', () => ({ trackServerEvent: mocks.track }));
vi.mock('@/lib/env-server', () => ({ env: {} }));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

import { checkOtpSendBotToken } from './otp-send-bot-check';

const base = {
  email: 'someone@gmail.com',
  ip: '203.0.113.7',
  hostname: 'jov.ie',
  userAgent: 'Mozilla/5.0 Chrome/142.0',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.configured.mockReturnValue(true);
});

describe('checkOtpSendBotToken', () => {
  it('records a verified token with the request context', async () => {
    mocks.verify.mockResolvedValueOnce({ success: true });
    const record = await checkOtpSendBotToken({ ...base, token: 'cf-token' });
    expect(mocks.verify).toHaveBeenCalledWith(
      'cf-token',
      '203.0.113.7',
      'jov.ie'
    );
    expect(record).toEqual({
      result: 'verified',
      reason: 'verified',
      client_status: 'token',
      ua_class: 'mac_chromium',
      cohort: 'customer',
    });
    expect(mocks.track).toHaveBeenCalledWith('auth_otp_bot_check', record);
  });

  it('records a rejected token with the Cloudflare error code', async () => {
    mocks.verify.mockResolvedValueOnce({
      success: false,
      reason: 'siteverify_failed',
      errorCodes: ['invalid-input-response'],
    });
    const record = await checkOtpSendBotToken({ ...base, token: 'forged' });
    expect(record.result).toBe('rejected');
    expect(record.reason).toBe('invalid-input-response');
  });

  it('records Cloudflare outages as unavailable', async () => {
    mocks.verify.mockResolvedValueOnce({
      success: false,
      reason: 'siteverify_timeout',
    });
    const record = await checkOtpSendBotToken({ ...base, token: 'cf-token' });
    expect(record.result).toBe('unavailable');
  });

  it.each([
    [null, 'no_header', 'none'],
    ['jv-unverified:error', 'client_unverified', 'error'],
  ])(
    'records %s as missing without calling Cloudflare',
    async (token, reason, status) => {
      const record = await checkOtpSendBotToken({ ...base, token });
      expect(mocks.verify).not.toHaveBeenCalled();
      expect(record).toMatchObject({
        result: 'missing',
        reason,
        client_status: status,
      });
    }
  );

  it('skips Cloudflare for the local bypass token', async () => {
    const record = await checkOtpSendBotToken({
      ...base,
      token: 'local-dev-turnstile-bypass',
    });
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(record.result).toBe('bypassed');
  });

  it('reports an unconfigured secret without calling Cloudflare', async () => {
    mocks.configured.mockReturnValue(false);
    const record = await checkOtpSendBotToken({ ...base, token: 'cf-token' });
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(record.result).toBe('unavailable');
  });

  it('never throws when analytics delivery fails', async () => {
    mocks.verify.mockResolvedValueOnce({ success: true });
    mocks.track.mockRejectedValueOnce(new Error('db down'));
    await expect(
      checkOtpSendBotToken({ ...base, token: 'cf-token' })
    ).resolves.toMatchObject({ result: 'verified' });
  });

  it('tags internal addresses as synthetic', async () => {
    const record = await checkOtpSendBotToken({
      ...base,
      email: 'canary@jov.ie',
      token: null,
    });
    expect(record.cohort).toBe('synthetic');
  });
});
