import 'server-only';

import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import {
  ENVELOPE_PREFIX,
  NON_PRODUCTION_FALLBACK_SECRET,
  resolveOAuthEncryptionKey,
} from './ba-secret-keys';

export {
  type BetterAuthSecretConfig,
  emailOtpAtRest,
  NON_PRODUCTION_FALLBACK_SECRET,
  type OAuthEncryptionKey,
  resolveOAuthEncryptionKey,
} from './ba-secret-keys';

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
export function withIdTokenReadDecryption<T extends object>(adapter: T): T {
  const target = adapter as MutableAccountReadAdapter;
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
