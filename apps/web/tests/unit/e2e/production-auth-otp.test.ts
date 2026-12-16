import { afterEach, describe, expect, it, vi } from 'vitest';
import { emailOtpAtRest } from '@/lib/auth/ba-secret-keys';
import { ENCRYPTED_OTP_SECRET_MISSING } from '@/lib/synthetic/production-auth-otp';
import { PRODUCTION_AUTH_SMOKE_EMAIL } from '../../e2e/utils/production-auth-credentials';
import {
  extractProductionAuthOtp,
  isProductionCanaryOtpEmail,
  newProdcertUserEmail,
  waitForProductionAuthOtp,
} from '../../e2e/utils/production-auth-otp';

const startedAtMs = Date.now();
const freshRecord = {
  value: '123456:0',
  created_at: new Date(startedAtMs + 1_000),
  expires_at: new Date(startedAtMs + 600_000),
};

const TEST_SECRET = 'unit-test-secret-value-32chars-min!!';

describe('production Better Auth OTP retrieval', () => {
  afterEach(() => {
    delete process.env.BETTER_AUTH_SECRET;
  });

  it('reads codes the product stores encrypted at rest (Dec 12 regression)', async () => {
    process.env.BETTER_AUTH_SECRET = TEST_SECRET;
    const envelope = await emailOtpAtRest.encrypt('654321');
    expect(envelope.startsWith('$ba$')).toBe(true);
    const encryptedRecord = { ...freshRecord, value: `${envelope}:0` };

    expect(
      await extractProductionAuthOtp(
        encryptedRecord,
        startedAtMs,
        startedAtMs + 2_000
      )
    ).toBe('654321');
    expect(
      await extractProductionAuthOtp(
        { ...encryptedRecord, value: `${envelope}:5` },
        startedAtMs,
        startedAtMs + 2_000
      )
    ).toBeNull();
    await expect(
      waitForProductionAuthOtp({
        email: PRODUCTION_AUTH_SMOKE_EMAIL,
        startedAtMs,
        environment: { BETTER_AUTH_SECRET: TEST_SECRET },
        loadRecord: vi.fn().mockResolvedValue(encryptedRecord),
        timeoutMs: 100,
        pollIntervalMs: 1,
      })
    ).resolves.toBe('654321');
  });

  it('fails loud instead of timing out when an encrypted code has no key', async () => {
    process.env.BETTER_AUTH_SECRET = TEST_SECRET;
    const envelope = await emailOtpAtRest.encrypt('654321');
    delete process.env.BETTER_AUTH_SECRET;
    await expect(
      waitForProductionAuthOtp({
        email: PRODUCTION_AUTH_SMOKE_EMAIL,
        startedAtMs,
        environment: {},
        loadRecord: vi
          .fn()
          .mockResolvedValue({ ...freshRecord, value: `${envelope}:0` }),
        timeoutMs: 5_000,
        pollIntervalMs: 1,
      })
    ).rejects.toThrow(ENCRYPTED_OTP_SECRET_MISSING);
  });

  it('extracts only a fresh unexpired six-digit OTP with an attempt counter', async () => {
    expect(
      await extractProductionAuthOtp(
        freshRecord,
        startedAtMs,
        startedAtMs + 2_000
      )
    ).toBe('123456');
    expect(
      await extractProductionAuthOtp(
        { ...freshRecord, value: '123456' },
        startedAtMs,
        startedAtMs + 2_000
      )
    ).toBeNull();
    expect(
      await extractProductionAuthOtp(
        { ...freshRecord, value: 'not-an-otp:0' },
        startedAtMs,
        startedAtMs + 2_000
      )
    ).toBeNull();
    expect(
      await extractProductionAuthOtp(
        { ...freshRecord, value: '123456:5' },
        startedAtMs,
        startedAtMs + 2_000
      )
    ).toBeNull();
  });

  it('rejects stale and expired records', async () => {
    expect(
      await extractProductionAuthOtp(
        {
          ...freshRecord,
          created_at: new Date(startedAtMs - 31_000),
        },
        startedAtMs,
        startedAtMs + 2_000
      )
    ).toBeNull();
    expect(
      await extractProductionAuthOtp(
        {
          ...freshRecord,
          expires_at: new Date(startedAtMs + 1_000),
        },
        startedAtMs,
        startedAtMs + 2_000
      )
    ).toBeNull();
  });

  it('polls the exact normalized email until a fresh OTP appears', async () => {
    const loadRecord = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(freshRecord);

    await expect(
      waitForProductionAuthOtp({
        email: `  ${PRODUCTION_AUTH_SMOKE_EMAIL.toUpperCase()} `,
        startedAtMs,
        loadRecord,
        timeoutMs: 100,
        pollIntervalMs: 1,
      })
    ).resolves.toBe('123456');
    expect(loadRecord).toHaveBeenCalledTimes(2);
    expect(loadRecord).toHaveBeenCalledWith(
      PRODUCTION_AUTH_SMOKE_EMAIL,
      startedAtMs
    );
  });

  it('fails closed when DATABASE_URL is unavailable', async () => {
    await expect(
      waitForProductionAuthOtp({
        email: PRODUCTION_AUTH_SMOKE_EMAIL,
        startedAtMs,
        environment: {},
      })
    ).rejects.toThrow(
      'Production Better Auth OTP retrieval requires DATABASE_URL.'
    );
  });

  it('refuses every identity outside the dedicated smoke account', async () => {
    const loadRecord = vi.fn();
    await expect(
      waitForProductionAuthOtp({
        email: 'other@example.com',
        startedAtMs,
        loadRecord,
      })
    ).rejects.toThrow(
      'Production Better Auth OTP retrieval refused a non-smoke identity.'
    );
    expect(loadRecord).not.toHaveBeenCalled();
  });

  it('reads exactly the tagged prodcert new-user canary and nothing near it', async () => {
    const loadRecord = vi.fn().mockResolvedValue(null);
    const ok = newProdcertUserEmail('Run-12345abc');
    expect(ok).toBe('browse-ready+synthetic-prodcert-run12345abc@jov.ie');
    expect(isProductionCanaryOtpEmail(ok)).toBe(true);
    for (const bad of [
      'browse-ready@jov.ie',
      'browse-ready+synthetic-prodcert-abc@jov.ie',
      'browse-ready+synthetic-prodcert-abcdef12@gmail.com',
      'browse-ready+synthetic-prodcert-abcdef12@evil.jov.ie',
      'someone+synthetic-prodcert-abcdef12@jov.ie',
      'browse-ready+synthetic-prodcert-abcdef12+x@jov.ie',
      'tim@jov.ie',
    ]) {
      expect(isProductionCanaryOtpEmail(bad), bad).toBe(false);
      await expect(
        waitForProductionAuthOtp({ email: bad, startedAtMs, loadRecord })
      ).rejects.toThrow('refused a non-smoke identity');
    }
    expect(loadRecord).not.toHaveBeenCalled();
  });

  it('deliberate red: the creator-ready smoke identity still resolves unchanged', () => {
    expect(isProductionCanaryOtpEmail('browse-ready+clerk_test@jov.ie')).toBe(
      true
    );
    expect(isProductionCanaryOtpEmail('browse+clerk_test@jov.ie')).toBe(false);
  });
});
