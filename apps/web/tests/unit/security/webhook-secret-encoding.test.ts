import { describe, expect, it } from 'vitest';
import {
  base64WebhookSecretSchema,
  hexWebhookSecretSchema,
  isCanonicalBase64WebhookSecret,
  isCanonicalHexWebhookSecret,
  MIN_WEBHOOK_SECRET_BYTES,
} from '@/lib/security/webhook-secret-encoding';

// Only synthetic values are asserted on, and only by accept/reject: no test
// prints a secret.
const HEX_32_BYTES =
  '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
const HEX_16_BYTES = '000102030405060708090a0b0c0d0e0f';
const BASE64_24_BYTES = Buffer.from('synthetic-webhook-key-1').toString(
  'base64'
);
const BASE64_13_BYTES = Buffer.from('synthetic-key').toString('base64');
// Svix issues unpadded base64 secrets.
const BASE64_24_BYTES_UNPADDED = BASE64_24_BYTES.replace(/=+$/, '');

describe('webhook secret encoding policy', () => {
  it('uses a 128-bit floor', () => {
    expect(MIN_WEBHOOK_SECRET_BYTES).toBe(16);
  });

  describe('hex (Printful)', () => {
    it.each([
      ['a 32-byte hex key', HEX_32_BYTES],
      ['a 16-byte hex key at the floor', HEX_16_BYTES],
      ['uppercase hex', HEX_16_BYTES.toUpperCase()],
    ])('accepts %s', (_name, value) => {
      expect(isCanonicalHexWebhookSecret(value)).toBe(true);
      expect(hexWebhookSecretSchema.safeParse(value).success).toBe(true);
    });

    it.each([
      // Pre-fix, every one of these decoded to a short or empty HMAC key
      // without any error, silently weakening the signature check.
      ['a value that is not hex at all', 'pf_secret'],
      ['a truncated hex key below the floor', HEX_16_BYTES.slice(0, 16)],
      ['an odd-length hex key', HEX_32_BYTES.slice(1)],
      ['hex with a trailing non-hex character', `${HEX_32_BYTES}z`],
      ['a base64 value in the hex slot', BASE64_24_BYTES],
      ['an empty value', ''],
    ])('rejects %s', (_name, value) => {
      expect(isCanonicalHexWebhookSecret(value)).toBe(false);
      expect(hexWebhookSecretSchema.safeParse(value).success).toBe(false);
    });
  });

  describe('base64 (Resend / Svix)', () => {
    it.each([
      ['a padded base64 key', BASE64_24_BYTES],
      ['the same key unpadded', BASE64_24_BYTES_UNPADDED],
      ['a whsec_-prefixed padded key', `whsec_${BASE64_24_BYTES}`],
      ['a whsec_-prefixed unpadded key', `whsec_${BASE64_24_BYTES_UNPADDED}`],
      ['the published Svix example key', 'whsec_plJ3nmyCDGBKInavdOK15jsl'],
    ])('accepts %s', (_name, value) => {
      expect(isCanonicalBase64WebhookSecret(value)).toBe(true);
      expect(base64WebhookSecretSchema.safeParse(value).success).toBe(true);
    });

    it.each([
      ['a truncated key below the floor', `whsec_${BASE64_13_BYTES}`],
      ['a value outside the base64 alphabet', 'not!a!base64!secret'],
      ['a value with characters outside the alphabet', 'abc$def$0123456789='],
      ['a value with interior padding', 'dGVzdA==dGVzdA=='],
      ['a prefix with no key after it', 'whsec_'],
      ['an empty value', ''],
    ])('rejects %s', (_name, value) => {
      expect(isCanonicalBase64WebhookSecret(value)).toBe(false);
      expect(base64WebhookSecretSchema.safeParse(value).success).toBe(false);
    });
  });
});
