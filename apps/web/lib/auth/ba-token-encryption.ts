import 'server-only';

import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';

/**
 * Non-production fallback matches `resolveSecret()` in better-auth.ts.
 * Production never uses it. The account-token backfill refuses it so a
 * local shell cannot encrypt a shared database with a public key.
 */
export const NON_PRODUCTION_FALLBACK_SECRET =
  'jovie-non-production-better-auth-fallback-secret';

const BA_DEFAULT_PLACEHOLDER = 'better-auth-secret-12345678901234567890';
const ENVELOPE_PREFIX = '$ba$';

export interface BetterAuthSecretConfig {
  keys: Map<number, string>;
  currentVersion: number;
  legacySecret?: string;
}

export type OAuthEncryptionKey = string | BetterAuthSecretConfig;

interface SecretEnv {
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_SECRETS?: string;
  VERCEL_ENV?: string;
}

function readSecretEnv(): SecretEnv {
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

/**
 * Matches Better Auth `isLikelyEncrypted` (oauth2/utils.mjs). Hex-looking
 * values are treated as ciphertext because string-key encryption is bare hex.
 * Do not use this for OTPs: a 6-digit code is valid hex.
 */
export function isBetterAuthOAuthCiphertext(token: string): boolean {
  if (token.startsWith(ENVELOPE_PREFIX)) return true;
  return token.length % 2 === 0 && /^[0-9a-f]+$/i.test(token);
}

export async function encryptOAuthToken(token: string): Promise<string> {
  if (!token || isBetterAuthOAuthCiphertext(token)) return token;
  return symmetricEncrypt({ key: resolveOAuthEncryptionKey(), data: token });
}

export async function decryptOAuthToken(token: string): Promise<string> {
  if (!token || !isBetterAuthOAuthCiphertext(token)) return token;
  return symmetricDecrypt({ key: resolveOAuthEncryptionKey(), data: token });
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

export async function encryptAccountIdTokenBeforeWrite(account: {
  idToken?: string | null;
}): Promise<{ data: { idToken: string } } | undefined> {
  const idToken = account.idToken;
  if (!idToken) return undefined;
  const encrypted = await encryptOAuthToken(idToken);
  if (encrypted === idToken) return undefined;
  return { data: { idToken: encrypted } };
}

const READ_WRAP = Symbol('baIdTokenReadWrap');

type AdapterTransaction = (
  callback: (tx: AccountReadAdapter) => unknown
) => Promise<unknown>;

type AccountReadAdapter = {
  findOne: (args: { model: string }) => Promise<unknown>;
  findMany: (args: { model: string }) => Promise<unknown>;
  transaction?: AdapterTransaction | false;
};

interface MutableAccountReadAdapter extends AccountReadAdapter {
  [READ_WRAP]?: true;
}

async function decryptAccountRow(row: unknown): Promise<unknown> {
  if (!row || typeof row !== 'object' || !('idToken' in row)) return row;
  const idToken = (row as { idToken?: unknown }).idToken;
  if (typeof idToken !== 'string' || !idToken) return row;
  if (!isBetterAuthOAuthCiphertext(idToken)) return row;
  return { ...row, idToken: await decryptOAuthToken(idToken) };
}

/**
 * Better Auth 1.7.25 writes `idToken` without `setTokenUtil` and reads it
 * back without `decryptOAuthToken`. Writes are encrypted in the account
 * hook. This patches the adapter instance in place so `idToken` reads come
 * back plaintext, including the as-is adapter used when
 * `transaction: false`.
 *
 * In place, not a copy: Better Auth keys its runtime schema check on the
 * adapter object identity (a WeakMap in @better-auth/core), so a wrapper
 * object would silently disable schema validation.
 */
export function withIdTokenReadDecryption<T extends AccountReadAdapter>(
  adapter: T
): T {
  const target = adapter as unknown as MutableAccountReadAdapter;
  if (target[READ_WRAP]) return adapter;
  const findOne = target.findOne.bind(target);
  const findMany = target.findMany.bind(target);
  const transaction =
    typeof target.transaction === 'function'
      ? target.transaction.bind(target)
      : null;

  target.findOne = async (args: { model: string }) => {
    const row = await findOne(args);
    if (args.model !== 'account') return row;
    return decryptAccountRow(row);
  };
  target.findMany = async (args: { model: string }) => {
    const rows = await findMany(args);
    if (args.model !== 'account' || !Array.isArray(rows)) return rows;
    return Promise.all(rows.map(decryptAccountRow));
  };
  if (transaction) {
    target.transaction = (callback: (tx: AccountReadAdapter) => unknown) =>
      transaction(tx => callback(withIdTokenReadDecryption(tx)));
  }
  target[READ_WRAP] = true;
  return adapter;
}

export function assertBackfillSecretAllowed(): void {
  if (
    !process.env.BETTER_AUTH_SECRET?.trim() &&
    !process.env.BETTER_AUTH_SECRETS?.trim()
  ) {
    throw new Error(
      'Set BETTER_AUTH_SECRET or BETTER_AUTH_SECRETS. The non-production fallback secret is refused.'
    );
  }
  const key = resolveOAuthEncryptionKey();
  if (key === NON_PRODUCTION_FALLBACK_SECRET) {
    throw new Error(
      'Refusing to encrypt account tokens with the non-production fallback secret'
    );
  }
}
