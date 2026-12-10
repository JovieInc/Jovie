import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BA_PLAINTEXT_LOOKUP_EXCEPTIONS,
  BA_SECRET_COLUMN_ALLOWLIST,
  type BaSecretProtection,
  scanBaSecretColumns,
} from '@/lib/auth/ba-secret-columns';
import { DETERMINISTIC_TEST_OTP } from '@/lib/auth/better-auth';

const mocks = vi.hoisted(() => ({
  betterAuth: vi.fn((options: unknown) => ({ options })),
  emailOTP: vi.fn((options: unknown) => ({ id: 'email-otp', options })),
  sendEmailOtp: vi.fn(),
  isDeterministicTestOtpEmail: vi.fn(() => false),
}));

vi.mock('better-auth', () => ({
  betterAuth: mocks.betterAuth,
}));
vi.mock('better-auth/adapters/drizzle', () => ({
  drizzleAdapter: vi.fn(() => (options: unknown) => ({
    id: 'drizzle',
    options,
  })),
}));
vi.mock('better-auth/next-js', () => ({
  nextCookies: vi.fn(() => ({ id: 'next-cookies' })),
}));
vi.mock('better-auth/plugins', () => ({
  bearer: vi.fn(() => ({ id: 'bearer' })),
  emailOTP: mocks.emailOTP,
  jwt: vi.fn(() => ({ id: 'jwt' })),
  oneTap: vi.fn(() => ({ id: 'one-tap' })),
  oneTimeToken: vi.fn(() => ({ id: 'one-time-token' })),
}));
vi.mock('@better-auth/oauth-provider', () => ({
  oauthProvider: vi.fn(() => ({ id: 'oauth-provider' })),
}));
vi.mock('@better-auth/passkey', () => ({
  passkey: vi.fn(() => ({ id: 'passkey' })),
}));
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/lib/auth/email-otp-sender', () => ({
  sendEmailOtp: mocks.sendEmailOtp,
}));
vi.mock('@/lib/auth/rate-limit-rules', () => ({
  AUTH_RATE_LIMIT_RULES: {},
  isDeterministicTestOtpEmail: mocks.isDeterministicTestOtpEmail,
}));

const PROTECTIONS = new Set<BaSecretProtection>([
  'encrypted',
  'hashed',
  'public-identifier',
]);

function authOptions(): {
  account?: { encryptOAuthTokens?: boolean };
  databaseHooks?: {
    account?: {
      create?: { before?: unknown };
      update?: { before?: unknown };
    };
  };
  database?: (options: unknown) => {
    findOne: (args: { model: string }) => Promise<unknown>;
  };
} {
  const options = mocks.betterAuth.mock.calls.at(-1)?.[0] as
    | ReturnType<typeof authOptions>
    | undefined;
  expect(options).toBeDefined();
  return options!;
}

function emailOtpOptions(): {
  storeOTP?: unknown;
  sendVerificationOTP?: unknown;
  generateOTP?: (input: { email: string }) => string;
} {
  const options = mocks.emailOTP.mock.calls.at(-1)?.[0] as
    | ReturnType<typeof emailOtpOptions>
    | undefined;
  expect(options).toBeDefined();
  return options!;
}

describe('Better Auth secret-at-rest config', () => {
  beforeEach(async () => {
    vi.resetModules();
    mocks.betterAuth.mockClear();
    mocks.emailOTP.mockClear();
    mocks.isDeterministicTestOtpEmail.mockReset();
    mocks.isDeterministicTestOtpEmail.mockReturnValue(false);
    await import('@/lib/auth/better-auth');
  });

  it('encrypts OAuth tokens and stores OTPs with an encrypt/decrypt pair', async () => {
    expect(authOptions().account?.encryptOAuthTokens).toBe(true);
    const storeOTP = emailOtpOptions().storeOTP as {
      encrypt?: (otp: string) => Promise<string>;
      decrypt?: (stored: string) => Promise<string>;
    };
    expect(typeof storeOTP).toBe('object');
    expect(storeOTP).not.toBe('plain');
    expect(storeOTP).not.toBe('hashed');
    expect(typeof storeOTP.encrypt).toBe('function');
    expect(typeof storeOTP.decrypt).toBe('function');
    const sealed = await storeOTP.encrypt?.('123456');
    expect(sealed).not.toContain('123456');
    expect(await storeOTP.decrypt?.(String(sealed))).toBe('123456');
    expect(await storeOTP.decrypt?.('654321')).toBe('654321');
    expect(storeOTP).toEqual(
      expect.objectContaining({
        encrypt: expect.any(Function),
        decrypt: expect.any(Function),
      })
    );
    expect(emailOtpOptions().sendVerificationOTP).toBe(mocks.sendEmailOtp);
  });

  it('still hands the deterministic plaintext code to generateOTP', () => {
    mocks.isDeterministicTestOtpEmail.mockReturnValueOnce(true);
    expect(emailOtpOptions().generateOTP?.({ email: 'e2e@example.test' })).toBe(
      DETERMINISTIC_TEST_OTP
    );
    mocks.isDeterministicTestOtpEmail.mockReturnValueOnce(false);
    expect(
      emailOtpOptions().generateOTP?.({ email: 'artist@example.test' })
    ).toBe('');
  });

  it('encrypts id tokens on account create and update', () => {
    const hooks = authOptions().databaseHooks?.account;
    expect(hooks?.create?.before).toEqual(expect.any(Function));
    expect(hooks?.update?.before).toBe(hooks?.create?.before);
  });
});

describe('ba_* secret column guard', () => {
  it('requires every secret-like column to be encrypted, hashed, or a public identifier', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'lib/db/schema/better-auth.ts'),
      'utf8'
    );
    const hits = scanBaSecretColumns(source);
    const scanned = hits.map(hit => hit.key).sort();
    const allowed = Object.keys(BA_SECRET_COLUMN_ALLOWLIST).sort();
    const exceptions = [...BA_PLAINTEXT_LOOKUP_EXCEPTIONS].sort();

    expect(exceptions).toEqual(['ba_sessions.token']);
    expect(scanned).toEqual([...allowed, ...exceptions].sort());
    for (const protection of Object.values(BA_SECRET_COLUMN_ALLOWLIST)) {
      expect(PROTECTIONS.has(protection)).toBe(true);
    }
    expect(BA_SECRET_COLUMN_ALLOWLIST['ba_accounts.access_token']).toBe(
      'encrypted'
    );
    expect(BA_SECRET_COLUMN_ALLOWLIST['ba_accounts.refresh_token']).toBe(
      'encrypted'
    );
    expect(BA_SECRET_COLUMN_ALLOWLIST['ba_accounts.id_token']).toBe(
      'encrypted'
    );
    expect(BA_SECRET_COLUMN_ALLOWLIST['ba_accounts.password']).toBe('hashed');
    expect(BA_SECRET_COLUMN_ALLOWLIST['ba_oauth_clients.client_secret']).toBe(
      'hashed'
    );
    expect(BA_SECRET_COLUMN_ALLOWLIST['ba_oauth_access_tokens.token']).toBe(
      'hashed'
    );
    expect(BA_SECRET_COLUMN_ALLOWLIST['ba_oauth_refresh_tokens.token']).toBe(
      'hashed'
    );
    expect(BA_SECRET_COLUMN_ALLOWLIST['ba_jwks.private_key']).toBe('encrypted');
  });
});
