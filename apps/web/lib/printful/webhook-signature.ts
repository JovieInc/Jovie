import 'server-only';

import crypto from 'node:crypto';
import { env } from '@/lib/env-server';
import { decodeHexWebhookSecret } from '@/lib/security/webhook-secret-encoding';

/**
 * Verifies the `x-pf-webhook-signature` HMAC-SHA-256 header.
 *
 * The key must be canonical hex: Node's `hex` decoder stops at the first
 * invalid character without throwing, so a truncated or mistyped secret would
 * otherwise silently shrink (or empty) the HMAC key and weaken every check.
 */
export function verifyPrintfulWebhookSignature(params: {
  readonly rawBody: string;
  readonly signature: string | null;
}): boolean {
  const key = decodeHexWebhookSecret(env.PRINTFUL_WEBHOOK_SECRET ?? '');
  if (!key || !params.signature) {
    return false;
  }

  const expected = crypto
    .createHmac('sha256', key)
    .update(params.rawBody)
    .digest('hex');
  const expectedBuffer = Buffer.from(expected);
  const receivedBuffer = Buffer.from(params.signature);

  return (
    expectedBuffer.length === receivedBuffer.length &&
    crypto.timingSafeEqual(expectedBuffer, receivedBuffer)
  );
}
