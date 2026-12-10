/**
 * Webhook signing-secret encoding policy.
 *
 * `Buffer.from(secret, 'hex')` and `Buffer.from(secret, 'base64')` never
 * throw: they stop at the first character outside the alphabet and decode an
 * empty buffer for a value that is not encoded at all. A truncated or
 * mistyped webhook secret therefore silently becomes a much shorter (or empty,
 * i.e. publicly known) HMAC key, and every verification keeps "working" with
 * a key nobody intended. These validators are the single place that decides
 * whether a configured webhook secret is canonical, so the environment schema
 * can fail closed at boot and the verifiers can refuse a degenerate key.
 */

import { z } from 'zod';

/** 128 bits: below this the configured value cannot be the intended secret. */
export const MIN_WEBHOOK_SECRET_BYTES = 16;

const HEX_ALPHABET = /^[0-9a-fA-F]+$/;
// Svix issues secrets as standard base64, unpadded, so padding is optional
// but never interior, and a length of 1 mod 4 cannot be base64 at all.
const BASE64_ALPHABET = /^[A-Za-z0-9+/]+={0,2}$/;
const SVIX_SECRET_PREFIX = 'whsec_';

function decodeHex(value: string): Buffer | null {
  if (!HEX_ALPHABET.test(value) || value.length % 2 !== 0) return null;
  const decoded = Buffer.from(value, 'hex');
  return decoded.length * 2 === value.length ? decoded : null;
}

function decodeBase64(value: string): Buffer | null {
  const body = value.startsWith(SVIX_SECRET_PREFIX)
    ? value.slice(SVIX_SECRET_PREFIX.length)
    : value;
  if (!BASE64_ALPHABET.test(body) || body.length % 4 === 1) return null;
  const decoded = Buffer.from(body, 'base64');
  // Canonical only: the re-encoding must round-trip, ignoring padding that
  // the configured value may legitimately omit.
  const roundTrip = decoded.toString('base64').replace(/=+$/, '');
  return roundTrip === body.replace(/=+$/, '') ? decoded : null;
}

/** True for an even-length hex secret that decodes to at least 16 bytes. */
export function isCanonicalHexWebhookSecret(value: string): boolean {
  const decoded = decodeHex(value);
  return decoded !== null && decoded.length >= MIN_WEBHOOK_SECRET_BYTES;
}

/** True for a canonical, possibly unpadded base64 (optionally `whsec_`-prefixed) secret of at least 16 bytes. */
export function isCanonicalBase64WebhookSecret(value: string): boolean {
  const decoded = decodeBase64(value);
  return decoded !== null && decoded.length >= MIN_WEBHOOK_SECRET_BYTES;
}

/** Decoded key bytes, or null when the value is not a canonical hex secret of at least 16 bytes. */
export function decodeHexWebhookSecret(value: string): Buffer | null {
  const decoded = decodeHex(value);
  return decoded !== null && decoded.length >= MIN_WEBHOOK_SECRET_BYTES
    ? decoded
    : null;
}

/** Decoded key bytes, or null when the value is not a canonical base64 secret of at least 16 bytes. */
export function decodeBase64WebhookSecret(value: string): Buffer | null {
  const decoded = decodeBase64(value);
  return decoded !== null && decoded.length >= MIN_WEBHOOK_SECRET_BYTES
    ? decoded
    : null;
}

const HEX_SECRET_MESSAGE = `must be an even-length hex string of at least ${MIN_WEBHOOK_SECRET_BYTES * 2} characters`;
const BASE64_SECRET_MESSAGE = `must be a canonical base64 string (optionally prefixed with ${SVIX_SECRET_PREFIX}) of at least ${MIN_WEBHOOK_SECRET_BYTES} bytes`;

export const hexWebhookSecretSchema = z
  .string()
  .refine(isCanonicalHexWebhookSecret, { message: HEX_SECRET_MESSAGE });

export const base64WebhookSecretSchema = z
  .string()
  .refine(isCanonicalBase64WebhookSecret, {
    message: BASE64_SECRET_MESSAGE,
  });
