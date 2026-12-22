import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';
import { env, isTestEnv } from '@/lib/env-server';

function getSigningKey(): string | undefined {
  const key = env.URL_ENCRYPTION_KEY ?? env.BETTER_AUTH_SECRET;
  if (key) return key;
  // No secrets configured in tests → fixed key; prod fails closed.
  return isTestEnv() ? 'signed-envelope-test-key' : undefined;
}

function sign(key: string, scope: string, subject: string, expiresAt: number) {
  return createHmac('sha256', key)
    .update(`${scope}:${subject}:${expiresAt}`)
    .digest('hex');
}

/**
 * `sig.expiresAt` proof for link tokens and unlock cookies. Never store a
 * value the visitor already has (an id, a URL token) as proof of access.
 */
export function signEnvelope(
  scope: string,
  subject: string,
  ttlMs: number
): string | null {
  const key = getSigningKey();
  if (!key) return null;
  const expiresAt = Date.now() + ttlMs;
  return `${sign(key, scope, subject, expiresAt)}.${expiresAt}`;
}

export function verifyEnvelope(
  scope: string,
  subject: string,
  token: string | null | undefined
): boolean {
  const key = getSigningKey();
  if (!key || !token) return false;
  const dot = token.indexOf('.');
  if (dot === -1) return false;
  const expiresAt = Number(token.substring(dot + 1));
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false;
  try {
    return timingSafeEqual(
      Buffer.from(token.substring(0, dot), 'hex'),
      Buffer.from(sign(key, scope, subject, expiresAt), 'hex')
    );
  } catch {
    return false;
  }
}
