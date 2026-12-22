import 'server-only';

import { createHash } from 'node:crypto';
import { env } from '@/lib/env-server';

/**
 * Build attribution context for a signature verification failure.
 *
 * Verification failed, so nothing in the payload can be trusted — the event
 * ID parsed from the raw body is diagnostic-only and must never drive
 * processing. Endpoint mode and a truncated secret fingerprint let us
 * attribute secret/deploy skew bursts (JOV-5851, JOV-1617) in Sentry without
 * logging the secret itself.
 */
export function buildSignatureFailureContext(
  body: string,
  signatureHeader: string,
  webhookSecret: string
): Record<string, unknown> {
  let unverifiedEventId: string | undefined;
  try {
    const parsed: unknown = JSON.parse(body);
    if (
      parsed !== null &&
      typeof parsed === 'object' &&
      typeof (parsed as { id?: unknown }).id === 'string'
    ) {
      unverifiedEventId = (parsed as { id: string }).id;
    }
  } catch {
    // Body was not JSON — nothing to attribute.
  }

  const signatureTimestamp = /(?:^|,)t=(\d+)/.exec(signatureHeader)?.[1];
  const signatureSchemeCount = (signatureHeader.match(/(?:^|,)v\d+=/g) ?? [])
    .length;

  const secretKey = env.STRIPE_SECRET_KEY?.trim();
  const endpointMode = secretKey?.startsWith('sk_live_')
    ? 'live'
    : secretKey?.startsWith('sk_test_')
      ? 'test'
      : 'unknown';

  return {
    route: '/api/stripe/webhooks',
    error_class: 'stripe_signature_verification_failed',
    unverifiedEventId,
    endpointMode,
    signatureTimestamp,
    signatureSchemeCount,
    webhookSecretFingerprint: createHash('sha256')
      .update(webhookSecret)
      .digest('hex')
      .slice(0, 12),
  };
}
