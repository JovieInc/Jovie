import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_RATE_LIMIT_RULES,
  isDeterministicTestOtpEmail,
  isSensitiveAuthRateLimitPath,
} from '@/lib/auth/rate-limit-rules';

const OTP_SEND_PATH = '/email-otp/send-verification-otp' as const;
const OTP_SIGN_IN_PATH = '/sign-in/email-otp' as const;
const OTP_PATHS = [OTP_SEND_PATH, OTP_SIGN_IN_PATH] as const;

function makeOtpRequest(
  path: (typeof OTP_PATHS)[number],
  body: unknown
): Request {
  return new Request(`http://localhost/api/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function resolveOtpRule(
  path: (typeof OTP_PATHS)[number],
  request: Request
) {
  const rule = AUTH_RATE_LIMIT_RULES[path];
  if (typeof rule !== 'function') {
    throw new Error(`expected the ${path} rule to be a function`);
  }
  return rule(request);
}

describe('Better Auth rate-limit policy', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps read-only session hydration out of the shared IP bucket', () => {
    expect(AUTH_RATE_LIMIT_RULES['/get-session']).toBe(false);
  });

  it('keeps credential and mutation endpoints rate-limited', () => {
    expect(AUTH_RATE_LIMIT_RULES['/sign-in/social']).toEqual({
      window: 60,
      max: 10,
    });
    expect(AUTH_RATE_LIMIT_RULES['/one-time-token/verify']).toEqual({
      window: 60,
      max: 10,
    });
  });

  it('uses a function rule for both email-OTP send and sign-in paths', () => {
    for (const path of OTP_PATHS) {
      expect(typeof AUTH_RATE_LIMIT_RULES[path]).toBe('function');
    }
  });

  it('classifies OTP, passwordless, and credential paths as Redis fail-closed', () => {
    for (const path of [
      '/email-otp/send-verification-otp',
      '/sign-in/email-otp',
      '/sign-in/social',
      '/sign-up/email',
      '/phone-number/send-otp',
      '/phone-number/verify',
      '/one-time-token/verify',
      '/request-password-reset',
      '/change-password',
      '/change-email',
    ]) {
      expect(isSensitiveAuthRateLimitPath(path)).toBe(true);
    }
    expect(isSensitiveAuthRateLimitPath('/get-session')).toBe(false);
    expect(isSensitiveAuthRateLimitPath('/ok')).toBe(false);
  });
});

describe('isDeterministicTestOtpEmail', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it('accepts the canonical +e2e and +clerk_test shapes under the E2E guard', () => {
    vi.stubEnv('E2E_TEST_MODE', '1');
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect(isDeterministicTestOtpEmail('artist+e2e@example.com')).toBe(true);
    expect(isDeterministicTestOtpEmail('artist+clerk_test@example.com')).toBe(
      true
    );
    expect(isDeterministicTestOtpEmail('artist+e2e+step2@example.com')).toBe(
      true
    );
  });

  it('rejects non-test email shapes even under the E2E guard', () => {
    vi.stubEnv('E2E_TEST_MODE', '1');
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect(isDeterministicTestOtpEmail('artist@example.com')).toBe(false);
    expect(isDeterministicTestOtpEmail('e2e@example.com')).toBe(false);
    expect(isDeterministicTestOtpEmail('artist+e2efoo@example.com')).toBe(
      false
    );
  });

  it('rejects test emails when E2E_TEST_MODE is not set', () => {
    vi.stubEnv('E2E_TEST_MODE', '');
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect(isDeterministicTestOtpEmail('artist+e2e@example.com')).toBe(false);
  });

  it('is hard-blocked on production deploys even with E2E_TEST_MODE=1', () => {
    vi.stubEnv('E2E_TEST_MODE', '1');
    vi.stubEnv('VERCEL_ENV', 'production');
    expect(isDeterministicTestOtpEmail('artist+e2e@example.com')).toBe(false);
  });
});

describe.each(OTP_PATHS)('email-OTP rate-limit rule (%s)', path => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it('disables limiting for deterministic E2E test emails under the guard', async () => {
    vi.stubEnv('E2E_TEST_MODE', '1');
    vi.stubEnv('VERCEL_ENV', 'development');
    const request = makeOtpRequest(path, { email: 'artist+e2e@example.com' });
    await expect(resolveOtpRule(path, request)).resolves.toBe(false);
    // The rule must leave the body intact for Better Auth's own parser.
    await expect(request.json()).resolves.toEqual({
      email: 'artist+e2e@example.com',
    });
  });

  it('keeps the 3-per-60s window for real emails even under the guard', async () => {
    vi.stubEnv('E2E_TEST_MODE', '1');
    vi.stubEnv('VERCEL_ENV', 'development');
    await expect(
      resolveOtpRule(path, makeOtpRequest(path, { email: 'fan@example.com' }))
    ).resolves.toEqual({ window: 60, max: 3 });
  });

  it('limits deterministic test emails when E2E_TEST_MODE is off', async () => {
    vi.stubEnv('E2E_TEST_MODE', '');
    vi.stubEnv('VERCEL_ENV', 'development');
    await expect(
      resolveOtpRule(
        path,
        makeOtpRequest(path, { email: 'artist+e2e@example.com' })
      )
    ).resolves.toEqual({ window: 60, max: 3 });
  });

  it('limits deterministic test emails on production even with E2E_TEST_MODE=1', async () => {
    vi.stubEnv('E2E_TEST_MODE', '1');
    vi.stubEnv('VERCEL_ENV', 'production');
    await expect(
      resolveOtpRule(
        path,
        makeOtpRequest(path, { email: 'artist+e2e@example.com' })
      )
    ).resolves.toEqual({ window: 60, max: 3 });
  });

  it('fails closed (stays limited) when the request body is unparseable', async () => {
    vi.stubEnv('E2E_TEST_MODE', '1');
    vi.stubEnv('VERCEL_ENV', 'development');
    await expect(
      resolveOtpRule(path, makeOtpRequest(path, 'not-json{{'))
    ).resolves.toEqual({ window: 60, max: 3 });
    await expect(
      resolveOtpRule(path, makeOtpRequest(path, { type: 'sign-in' }))
    ).resolves.toEqual({ window: 60, max: 3 });
  });

  it('gives the production certification canaries a bounded raised budget on production', async () => {
    vi.stubEnv('E2E_TEST_MODE', '1');
    vi.stubEnv('VERCEL_ENV', 'production');
    // Seeded returning canary (JOV-9625).
    await expect(
      resolveOtpRule(
        path,
        makeOtpRequest(path, { email: 'browse-ready+clerk_test@jov.ie' })
      )
    ).resolves.toEqual({ window: 60, max: 10 });
    // Per-run new-user canary (JOV-9625).
    await expect(
      resolveOtpRule(
        path,
        makeOtpRequest(path, {
          email: 'browse-ready+synthetic-prodcert-411474858891@jov.ie',
        })
      )
    ).resolves.toEqual({ window: 60, max: 10 });
  });

  it('keeps the raised canary budget bounded — it is a limit, never a bypass', async () => {
    vi.stubEnv('E2E_TEST_MODE', '1');
    vi.stubEnv('VERCEL_ENV', 'production');
    const rule = await resolveOtpRule(
      path,
      makeOtpRequest(path, { email: 'browse-ready+clerk_test@jov.ie' })
    );
    expect(rule).not.toBe(false);
    expect(rule).toEqual({ window: 60, max: 10 });
  });

  it('gives the inbox canary the bounded budget only on the configured mailbox', async () => {
    vi.stubEnv('E2E_TEST_MODE', '1');
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('E2E_PROD_SIGNUP_EMAIL_BASE', 'signup@canary.example.com');
    const ruleFor = (email: string) =>
      resolveOtpRule(path, makeOtpRequest(path, { email }));
    await expect(
      ruleFor('signup+synthetic-canary-run111111@canary.example.com')
    ).resolves.toEqual({ window: 60, max: 10 });
    for (const email of [
      'signup+synthetic-canary-run111111@example.com',
      'signup+synthetic-unknown-run111111@canary.example.com',
      'signup@canary.example.com',
    ]) {
      await expect(ruleFor(email), email).resolves.toEqual({
        window: 60,
        max: 3,
      });
    }
    vi.stubEnv('E2E_PROD_SIGNUP_EMAIL_BASE', '');
    await expect(
      ruleFor('signup+synthetic-canary-run111111@canary.example.com')
    ).resolves.toEqual({ window: 60, max: 3 });
  });

  it('does not extend the canary budget to lookalike or other addresses', async () => {
    vi.stubEnv('E2E_TEST_MODE', '1');
    vi.stubEnv('VERCEL_ENV', 'production');
    await expect(
      resolveOtpRule(
        path,
        makeOtpRequest(path, {
          email: 'browse-ready+synthetic-prodcert-not-a-run@jov.ie',
        })
      )
    ).resolves.toEqual({ window: 60, max: 3 });
    await expect(
      resolveOtpRule(
        path,
        makeOtpRequest(path, { email: 'browse-ready+clerk_test@example.com' })
      )
    ).resolves.toEqual({ window: 60, max: 3 });
    await expect(
      resolveOtpRule(
        path,
        makeOtpRequest(path, { email: 'browse-ready@jov.ie' })
      )
    ).resolves.toEqual({ window: 60, max: 3 });
  });
});
