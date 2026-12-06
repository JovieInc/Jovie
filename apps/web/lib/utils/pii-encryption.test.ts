import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decryptPII, encryptPII, reencryptPII } from './pii-encryption';

const context = ['connector_accounts', 'account-a', 'refresh_token'] as const;
const value = 'synthetic-token-🔒';

beforeEach(() => {
  const firstKey = randomBytes(32).toString('base64');
  vi.stubEnv('PII_ENCRYPTION_KEY', 'synthetic-v0-fixture');
  vi.stubEnv(
    'PII_ENCRYPTION_KEYRING',
    JSON.stringify({
      first: firstKey,
      alias: firstKey,
      second: randomBytes(32).toString('base64'),
    })
  );
  vi.stubEnv('PII_ENCRYPTION_ACTIVE_KEY_ID', 'first');
});

afterEach(() => vi.unstubAllEnvs());

describe('PII record rotation', () => {
  it('authenticates the version, algorithm, key ID, record and field', () => {
    const encrypted = encryptPII(value, context)!;
    expect(decryptPII(encrypted, context)).toBe(value);
    expect(decryptPII(encrypted)).toBeNull();
    expect(
      decryptPII(encrypted, [
        'connector_accounts',
        'account-b',
        'refresh_token',
      ])
    ).toBeNull();
    expect(
      decryptPII(encrypted, ['connector_accounts', 'account-a', 'access_token'])
    ).toBeNull();

    for (const [original, replacement] of [
      [':v1:', ':v2:'],
      [':aes-256-gcm:', ':aes-128-gcm:'],
      [':first:', ':alias:'],
      [':first:', ':second:'],
      [':first:', ':unknown:'],
    ]) {
      expect(
        decryptPII(encrypted.replace(original, replacement), context)
      ).toBeNull();
    }
    const [prefix, version, algorithm, keyId, nonce, tag, ciphertext] =
      encrypted.split(':');
    const alteredCiphertext = Buffer.from(ciphertext, 'base64');
    alteredCiphertext[0] ^= 1;
    expect(
      decryptPII(
        [
          prefix,
          version,
          algorithm,
          keyId,
          nonce,
          tag,
          alteredCiphertext.toString('base64'),
        ].join(':'),
        context
      )
    ).toBeNull();
    expect(
      decryptPII(encrypted.split(':').slice(0, -1).join(':'), context)
    ).toBeNull();
  });

  it('fails closed on recognized records and writes when key material is missing', () => {
    const encrypted = encryptPII(value, context)!;
    vi.stubEnv('PII_ENCRYPTION_KEY', undefined);
    vi.stubEnv('PII_ENCRYPTION_KEYRING', undefined);
    expect(decryptPII(encrypted, context)).toBeNull();
    expect(() => encryptPII(value, context)).toThrow(
      'Failed to encrypt PII data'
    );

    vi.stubEnv('PII_ENCRYPTION_ACTIVE_KEY_ID', undefined);
    expect(decryptPII(encrypted, context)).toBeNull();
    expect(decryptPII('AAAAAAAAAAAAAAAAAAAAAA==:truncated')).toBeNull();

    vi.stubEnv('VERCEL_ENV', 'preview');
    expect(() => encryptPII(value)).toThrow('No PII encryption key configured');
  });

  it('reads mixed formats, resumes rotation and rolls back with both keys retained', () => {
    vi.stubEnv('PII_ENCRYPTION_ACTIVE_KEY_ID', undefined);
    // Fixed synthetic record produced by the historical writer.
    const legacy =
      'BwcHBwcHBwcHBwcHBwcHBw==:3zA+lCyfwvSvfDNZZ8b4vg==:hN/q8PEricVqV31OyeLxObWvL4w=';
    expect(encryptPII(value)?.split(':')).toHaveLength(3);
    expect(decryptPII(legacy, context)).toBe(value);

    vi.stubEnv('PII_ENCRYPTION_ACTIVE_KEY_ID', 'first');
    const first = encryptPII(value, context)!;
    const rows = [legacy, first];

    vi.stubEnv('PII_ENCRYPTION_ACTIVE_KEY_ID', 'second');
    rows[0] = reencryptPII(rows[0], context);
    const firstCommittedValue = rows[0];
    expect(rows.map(row => decryptPII(row, context))).toEqual([value, value]);
    const resumed = rows.map(row => reencryptPII(row, context));
    expect(resumed[0]).toBe(firstCommittedValue);
    expect(resumed[1]).not.toBe(first);
    expect(() =>
      reencryptPII(resumed[1], ['other', 'account-a', 'refresh_token'])
    ).toThrow('Failed to rotate PII data');
    expect(() => reencryptPII('legacy plaintext', context)).toThrow(
      'Failed to rotate PII data'
    );

    vi.stubEnv('PII_ENCRYPTION_ACTIVE_KEY_ID', 'first');
    expect(encryptPII(value, context)).toContain(':first:');
    expect(resumed.map(row => decryptPII(row, context))).toEqual([
      value,
      value,
    ]);
  });
});
