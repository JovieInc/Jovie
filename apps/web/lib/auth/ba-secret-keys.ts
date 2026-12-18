import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';

/**
 * Better Auth secret resolution and the email OTP at-rest envelope.
 *
 * No `server-only` import on purpose: the production auth canary reader
 * (`lib/synthetic/production-auth-otp.ts`) runs in Playwright and CI
 * scripts under plain Node, and must decrypt sign-in codes with exactly
 * the code the product uses to encrypt them. Nothing here holds a secret;
 * values come from the caller's environment at call time.
 */

/**
 * Non-production fallback matches `resolveSecret()` in better-auth.ts.
 * Production never uses it. The account-token backfill refuses it so a
 * local shell cannot encrypt a shared database with a public key.
 */
export const NON_PRODUCTION_FALLBACK_SECRET =
  'jovie-non-production-better-auth-fallback-secret';

export const BA_DEFAULT_PLACEHOLDER = 'better-auth-secret-12345678901234567890';
export const ENVELOPE_PREFIX = '$ba$';

export interface BetterAuthSecretConfig {
  keys: Map<number, string>;
  currentVersion: number;
  legacySecret?: string;
}

export type OAuthEncryptionKey = string | BetterAuthSecretConfig;

export interface SecretEnv {
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_SECRETS?: string;
  VERCEL_ENV?: string;
}

export function readSecretEnv(): SecretEnv {
  return {
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    BETTER_AUTH_SECRETS: process.env.BETTER_AUTH_SECRETS,
    VERCEL_ENV: process.env.VERCEL_ENV,
  };
}

/**
 * Same secret Better Auth passes to `setTokenUtil` / `decryptOAuthToken`.
 * A `BETTER_AUTH_SECRETS` list becomes a versioned config (envelope
 * ciphertext). Otherwise the key is the raw secret and ciphertext is
 * bare hex, which is what 1.7.25 writes when `encryptOAuthTokens` is on.
 */
export function resolveOAuthEncryptionKey(
  env: SecretEnv = readSecretEnv()
): OAuthEncryptionKey {
  const legacy = resolveLegacySecret(env);
  const secrets = parseSecretsEnv(env.BETTER_AUTH_SECRETS);
  if (!secrets) {
    if (!legacy) {
      throw new Error('BETTER_AUTH_SECRET is required to encrypt auth secrets');
    }
    return legacy;
  }
  const keys = new Map(secrets.map(entry => [entry.version, entry.value]));
  return {
    keys,
    currentVersion: secrets[0]?.version ?? 1,
    legacySecret:
      legacy && legacy !== BA_DEFAULT_PLACEHOLDER ? legacy : undefined,
  };
}

function resolveLegacySecret(env: SecretEnv): string {
  const configured = env.BETTER_AUTH_SECRET?.trim();
  if (configured) return configured;
  if (env.VERCEL_ENV === 'production') return '';
  return NON_PRODUCTION_FALLBACK_SECRET;
}

function parseSecretsEnv(
  value: string | undefined
): Array<{ version: number; value: string }> | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return trimmed.split(',').map((entry, index) => {
    const item = entry.trim();
    const colon = item.indexOf(':');
    if (colon === -1) {
      throw new Error(
        `Invalid BETTER_AUTH_SECRETS entry at position ${index + 1}`
      );
    }
    const version = Number.parseInt(item.slice(0, colon), 10);
    if (!Number.isInteger(version) || version < 0) {
      throw new Error(
        `Invalid BETTER_AUTH_SECRETS version at position ${index + 1}`
      );
    }
    const secret = item.slice(colon + 1).trim();
    if (!secret) {
      throw new Error(`Empty BETTER_AUTH_SECRETS value for version ${version}`);
    }
    return { version, value: secret };
  });
}

function otpEnvelopeKey(material: string): BetterAuthSecretConfig {
  return { keys: new Map([[1, material]]), currentVersion: 1 };
}

function otpSecretMaterial(env: SecretEnv = readSecretEnv()): string {
  const key = resolveOAuthEncryptionKey(env);
  if (typeof key === 'string') return key;
  const current = key.keys.get(key.currentVersion);
  if (!current) {
    throw new Error('Better Auth current secret version is missing');
  }
  return current;
}

/**
 * Email OTP storage. Always uses the `$ba$` envelope so a legacy 6-digit
 * code is not mistaken for ciphertext. `decrypt` returns non-envelope
 * values unchanged so in-flight plaintext OTPs still verify after deploy.
 * The plaintext code passed to `sendVerificationOTP` is unaffected.
 */
export const emailOtpAtRest = {
  async encrypt(otp: string): Promise<string> {
    return symmetricEncrypt({
      key: otpEnvelopeKey(otpSecretMaterial()),
      data: otp,
    });
  },
  async decrypt(stored: string): Promise<string> {
    if (!stored.startsWith(ENVELOPE_PREFIX)) return stored;
    return symmetricDecrypt({
      key: otpEnvelopeKey(otpSecretMaterial()),
      data: stored,
    });
  },
};
