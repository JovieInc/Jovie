import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  decryptOAuthToken,
  emailOtpAtRest,
  encryptAccountIdTokenBeforeWrite,
  encryptOAuthToken,
  isBetterAuthOAuthCiphertext,
  withIdTokenReadDecryption,
} from './ba-token-encryption';

const SECRET = 'unit-test-secret-value-32chars-min!!';
const PLAIN_OTP = '424242';
const JWT_FIXTURE = 'header.payload.signature';

type VerifyStoredOtp = (
  ctx: unknown,
  opts: { storeOTP: typeof emailOtpAtRest },
  stored: string,
  otp: string
) => Promise<boolean>;

const { verifyStoredOTP } = (await import(
  pathToFileURL(
    new URL(
      '../../node_modules/better-auth/dist/plugins/email-otp/otp-token.mjs',
      import.meta.url
    ).pathname
  ).href
)) as { verifyStoredOTP: VerifyStoredOtp };

function verify(stored: string, otp: string) {
  return verifyStoredOTP({}, { storeOTP: emailOtpAtRest }, stored, otp);
}

describe('email OTP at rest', () => {
  afterEach(() => {
    delete process.env.BETTER_AUTH_SECRET;
    delete process.env.BETTER_AUTH_SECRETS;
    delete process.env.VERCEL_ENV;
  });

  it('verifies an encrypted OTP, a legacy plaintext OTP, and rejects a wrong OTP', async () => {
    process.env.BETTER_AUTH_SECRET = SECRET;
    const encrypted = await emailOtpAtRest.encrypt(PLAIN_OTP);

    expect(encrypted.startsWith('$ba$')).toBe(true);
    expect(encrypted).not.toBe(PLAIN_OTP);
    await expect(verify(encrypted, PLAIN_OTP)).resolves.toBe(true);
    await expect(verify(encrypted, '000000')).resolves.toBe(false);
    await expect(verify(PLAIN_OTP, PLAIN_OTP)).resolves.toBe(true);
    await expect(verify(PLAIN_OTP, '000000')).resolves.toBe(false);
    await expect(emailOtpAtRest.decrypt(PLAIN_OTP)).resolves.toBe(PLAIN_OTP);
  });
});

describe('OAuth token encryption', () => {
  afterEach(() => {
    delete process.env.BETTER_AUTH_SECRET;
    delete process.env.BETTER_AUTH_SECRETS;
    delete process.env.VERCEL_ENV;
  });

  it('round-trips provider tokens and leaves legacy plaintext unchanged on decrypt', async () => {
    process.env.BETTER_AUTH_SECRET = SECRET;
    const encrypted = await encryptOAuthToken(JWT_FIXTURE);

    expect(isBetterAuthOAuthCiphertext(encrypted)).toBe(true);
    expect(encrypted).not.toBe(JWT_FIXTURE);
    await expect(decryptOAuthToken(encrypted)).resolves.toBe(JWT_FIXTURE);
    await expect(decryptOAuthToken(JWT_FIXTURE)).resolves.toBe(JWT_FIXTURE);
    await expect(encryptOAuthToken(encrypted)).resolves.toBe(encrypted);
  });

  it('encrypts id tokens on write and decrypts them on read', async () => {
    process.env.BETTER_AUTH_SECRET = SECRET;
    const written = await encryptAccountIdTokenBeforeWrite({
      idToken: JWT_FIXTURE,
    });
    expect(written?.data.idToken).toBeTruthy();
    expect(written?.data.idToken).not.toBe(JWT_FIXTURE);
    await expect(
      encryptAccountIdTokenBeforeWrite({ idToken: written?.data.idToken })
    ).resolves.toBeUndefined();

    const stored = written?.data.idToken ?? '';
    const base = {
      async findOne(_args: { model: string }) {
        return { id: 'acct-1', idToken: stored };
      },
      async findMany(_args: { model: string }) {
        return [{ id: 'acct-1', idToken: stored }];
      },
    };
    const adapter = withIdTokenReadDecryption(base);
    // In place: Better Auth keys its runtime schema check on this identity.
    expect(adapter).toBe(base);
    expect(withIdTokenReadDecryption(adapter)).toBe(adapter);

    await expect(adapter.findOne({ model: 'account' })).resolves.toEqual({
      id: 'acct-1',
      idToken: JWT_FIXTURE,
    });
    await expect(adapter.findMany({ model: 'account' })).resolves.toEqual([
      { id: 'acct-1', idToken: JWT_FIXTURE },
    ]);
    await expect(adapter.findOne({ model: 'user' })).resolves.toEqual({
      id: 'acct-1',
      idToken: stored,
    });
  });

  it('passes a legacy plaintext id token through on read', async () => {
    process.env.BETTER_AUTH_SECRET = SECRET;
    const adapter = withIdTokenReadDecryption({
      async findOne(_args: { model: string }) {
        return { idToken: JWT_FIXTURE };
      },
      async findMany(_args: { model: string }) {
        return [];
      },
    });
    await expect(adapter.findOne({ model: 'account' })).resolves.toEqual({
      idToken: JWT_FIXTURE,
    });
  });
});
