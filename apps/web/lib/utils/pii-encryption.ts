/**
 * PII Encryption Utilities
 * Field-level AES-256-GCM encryption for Personally Identifiable Information
 *
 * Encrypts: email, phone, IP address
 * Compliance: GDPR, CCPA
 */

import crypto from 'node:crypto';
import { env, isTestEnv } from '@/lib/env-server';
import { captureError, captureWarning } from '@/lib/error-tracking';

const ALGORITHM = 'aes-256-gcm';
const PREFIX = '~pii';
const VERSION = 'v1';
const KEY_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const LEGACY_IV_LENGTH = 16;
const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;
const KEY_LENGTH = 32;
const SCRYPT_WORK_FACTOR = Object.freeze({
  N: 2 ** 17,
  r: 8,
  p: 1,
  maxmem: 256 * 1024 * 1024,
});

/** Stable identifiers supplied by the caller, never taken from the envelope. */
export type PIIEncryptionContext = readonly [
  scope: string,
  recordId: string,
  field: string,
];

function legacyKey(): Buffer {
  if (!env.PII_ENCRYPTION_KEY) {
    throw new Error('Legacy PII encryption key is unavailable');
  }
  return crypto.scryptSync(
    env.PII_ENCRYPTION_KEY,
    'jovie-pii-salt',
    KEY_LENGTH,
    SCRYPT_WORK_FACTOR
  );
}

function decodeBase64(value: string, expectedLength?: number): Buffer {
  const bytes = Buffer.from(value, 'base64');
  if (
    bytes.toString('base64') !== value ||
    (expectedLength !== undefined && bytes.length !== expectedLength)
  ) {
    throw new Error('Invalid PII encryption encoding');
  }
  return bytes;
}

function versionedKey(keyId: string): Buffer {
  let keys: unknown;
  try {
    keys = JSON.parse(env.PII_ENCRYPTION_KEYRING ?? '{}');
  } catch {
    throw new Error('Invalid PII encryption keyring');
  }

  if (
    !KEY_ID.test(keyId) ||
    !keys ||
    typeof keys !== 'object' ||
    Array.isArray(keys)
  ) {
    throw new Error('Invalid PII encryption key configuration');
  }
  const material = Object.getOwnPropertyDescriptor(keys, keyId)?.value;
  if (typeof material !== 'string') {
    throw new Error('PII encryption key is unavailable');
  }
  return decodeBase64(material, KEY_LENGTH);
}

function additionalData(keyId: string, context?: PIIEncryptionContext): Buffer {
  return Buffer.from(
    JSON.stringify([PREFIX, VERSION, ALGORITHM, keyId, context ?? null])
  );
}

function isVersioned(value: string): boolean {
  return value.startsWith(PREFIX);
}

function isLegacyEncrypted(value: string): boolean {
  const parts = value.split(':');
  // Preserve the historical three-component interpretation. Also reserve a
  // canonical legacy IV followed by a separator if the rest was truncated.
  return (
    parts.length === 3 ||
    (parts.length > 1 && /^[A-Za-z0-9+/]{22}==$/.test(parts[0]))
  );
}

function decryptEncrypted(
  value: string,
  context?: PIIEncryptionContext
): string {
  if (isVersioned(value)) {
    const parts = value.split(':');
    const [prefix, version, algorithm, keyId, nonce, tag, ciphertext] = parts;
    if (
      parts.length !== 7 ||
      prefix !== PREFIX ||
      version !== VERSION ||
      algorithm !== ALGORITHM
    ) {
      throw new Error('Unsupported PII encryption envelope');
    }
    const decipher = crypto.createDecipheriv(
      ALGORITHM,
      versionedKey(keyId),
      decodeBase64(nonce, NONCE_LENGTH),
      { authTagLength: TAG_LENGTH }
    );
    decipher.setAAD(additionalData(keyId, context));
    decipher.setAuthTag(decodeBase64(tag, TAG_LENGTH));
    return Buffer.concat([
      decipher.update(decodeBase64(ciphertext)),
      decipher.final(),
    ]).toString('utf8');
  }

  if (!isLegacyEncrypted(value)) {
    throw new Error('Expected encrypted PII');
  }
  const parts = value.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid legacy PII encryption envelope');
  }
  const [iv, tag, ciphertext] = parts;
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    legacyKey(),
    Buffer.from(iv, 'base64'),
    { authTagLength: TAG_LENGTH }
  );
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([
    decipher.update(ciphertext, 'base64'),
    decipher.final(),
  ]).toString('utf8');
}

function encryptVersioned(
  value: string,
  keyId: string,
  context?: PIIEncryptionContext
): string {
  const nonce = crypto.randomBytes(NONCE_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, versionedKey(keyId), nonce);
  cipher.setAAD(additionalData(keyId, context));
  const ciphertext = Buffer.concat([
    cipher.update(value, 'utf8'),
    cipher.final(),
  ]);
  return [
    PREFIX,
    VERSION,
    ALGORITHM,
    keyId,
    nonce.toString('base64'),
    cipher.getAuthTag().toString('base64'),
    ciphertext.toString('base64'),
  ].join(':');
}

export function isPIIEncryptionEnabled(): boolean {
  return Boolean(
    env.PII_ENCRYPTION_KEY || env.PII_ENCRYPTION_ACTIVE_KEY_ID !== undefined
  );
}

function assertPlaintextAllowedWithoutKey(): void {
  const deployment = env.VERCEL_ENV || env.NODE_ENV || 'development';
  if (deployment === 'production' || deployment === 'preview') {
    throw new Error('No PII encryption key configured for this deployment');
  }
  if (env.NODE_ENV !== 'development' && !isTestEnv()) {
    throw new TypeError('PII encryption key not configured');
  }
}

export function encryptPII(
  value: string | null | undefined,
  context?: PIIEncryptionContext
): string | null {
  if (!value) return null;

  if (!isPIIEncryptionEnabled()) {
    assertPlaintextAllowedWithoutKey();
    captureWarning(
      '[PII Encryption] Key unavailable; storing development plaintext'
    );
    return value;
  }

  try {
    const keyId = env.PII_ENCRYPTION_ACTIVE_KEY_ID;
    if (keyId !== undefined) return encryptVersioned(value, keyId, context);

    // Readers can be deployed ahead of activation. Keep v0 writes until then.
    const iv = crypto.randomBytes(LEGACY_IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, legacyKey(), iv);
    const ciphertext = Buffer.concat([
      cipher.update(value, 'utf8'),
      cipher.final(),
    ]);
    return [
      iv.toString('base64'),
      cipher.getAuthTag().toString('base64'),
      ciphertext.toString('base64'),
    ].join(':');
  } catch {
    captureError(
      '[PII Encryption] Failed to encrypt',
      new Error('PII encryption failed')
    );
    throw new SyntaxError('Failed to encrypt PII data');
  }
}

export function decryptPII(
  value: string | null | undefined,
  context?: PIIEncryptionContext
): string | null {
  if (!value) return null;

  if (isVersioned(value) || isLegacyEncrypted(value)) {
    try {
      return decryptEncrypted(value, context);
    } catch {
      captureError(
        '[PII Encryption] Decryption failed',
        new Error('PII authentication failed')
      );
      return null;
    }
  }

  if (!isPIIEncryptionEnabled()) assertPlaintextAllowedWithoutKey();
  captureWarning('[PII Encryption] Detected legacy unencrypted PII data');
  return value;
}

/**
 * Re-encrypt one authenticated record for a caller-owned compare-and-swap.
 * An already current record is authenticated before being returned unchanged.
 */
export function reencryptPII(
  value: string,
  context?: PIIEncryptionContext
): string {
  try {
    const keyId = env.PII_ENCRYPTION_ACTIVE_KEY_ID;
    if (!keyId) throw new Error('No active PII encryption key');
    const plaintext = decryptEncrypted(value, context);
    if (value.startsWith(`${PREFIX}:${VERSION}:${ALGORITHM}:${keyId}:`)) {
      return value;
    }
    return encryptVersioned(plaintext, keyId, context);
  } catch {
    throw new Error('Failed to rotate PII data');
  }
}

/**
 * Encrypts an email address
 */
export function encryptEmail(email: string | null | undefined): string | null {
  return encryptPII(email);
}

/**
 * Decrypts an email address
 */
export function decryptEmail(
  encryptedEmail: string | null | undefined
): string | null {
  return decryptPII(encryptedEmail);
}

/**
 * Encrypts a phone number
 */
export function encryptPhone(phone: string | null | undefined): string | null {
  return encryptPII(phone);
}

/**
 * Decrypts a phone number
 */
export function decryptPhone(
  encryptedPhone: string | null | undefined
): string | null {
  return decryptPII(encryptedPhone);
}

/**
 * Encrypts an IP address
 */
export function encryptIP(ip: string | null | undefined): string | null {
  return encryptPII(ip);
}

/**
 * Decrypts an IP address
 */
export function decryptIP(
  encryptedIP: string | null | undefined
): string | null {
  return decryptPII(encryptedIP);
}

/**
 * Masks an IP address for fingerprinting (IPv4: x.x.x.0, IPv6: first 4 segments)
 * This provides privacy while still allowing visitor identification
 */
export function maskIPForFingerprint(ip: string | null | undefined): string {
  if (!ip) return 'unknown';

  // IPv6
  if (ip.includes(':')) {
    const segments = ip.split(':');
    return segments.slice(0, 4).join(':') + '::';
  }

  // IPv4
  const octets = ip.split('.');
  if (octets.length >= 3) {
    return `${octets.slice(0, 3).join('.')}.0`;
  }

  return 'unknown';
}

/**
 * Creates a deterministic hash of PII for lookup purposes
 * This allows finding records without storing plaintext
 */
export function hashPIIForLookup(
  value: string | null | undefined
): string | null {
  if (!value) return null;

  const normalizedValue = value.toLowerCase().trim();
  return crypto
    .createHash('sha256')
    .update(`jovie:${normalizedValue}`)
    .digest('hex');
}

/**
 * Batch encrypt multiple PII fields
 */
export function encryptPIIFields<T extends Record<string, unknown>>(
  data: T,
  fields: (keyof T)[]
): T {
  const result = { ...data };
  for (const field of fields) {
    const value = result[field];
    if (typeof value === 'string' || value === null || value === undefined) {
      (result as Record<string, unknown>)[field as string] = encryptPII(
        value as string | null | undefined
      );
    }
  }
  return result;
}

/**
 * Batch decrypt multiple PII fields
 */
export function decryptPIIFields<T extends Record<string, unknown>>(
  data: T,
  fields: (keyof T)[]
): T {
  const result = { ...data };
  for (const field of fields) {
    const value = result[field];
    if (typeof value === 'string' || value === null || value === undefined) {
      (result as Record<string, unknown>)[field as string] = decryptPII(
        value as string | null | undefined
      );
    }
  }
  return result;
}
