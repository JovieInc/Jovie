/**
 * Binds the pure secret redactor to a Sentry event.
 *
 * Kept out of `config.ts` so the shared beforeSend module stays within its
 * line budget. `scrubPii` calls `scrubEventDeep` last, after drop filters.
 *
 * @module lib/sentry/scrub-event
 */

import type * as Sentry from '@sentry/nextjs';
import {
  redactSensitiveString,
  redactSensitiveValue,
} from '@/lib/sentry/redact-sensitive';

type SentryEvent = Sentry.ErrorEvent;

/**
 * Headers replaced before an event leaves the process. Matched by exact
 * lowercase name in `scrubPii`; deep redaction also catches case variants.
 */
export const SENSITIVE_HEADERS = [
  'authorization',
  'cookie',
  'set-cookie',
  'proxy-authorization',
  'x-release-key',
  'x-middleware-request-x-release-key',
  'x-api-key',
  'x-auth-token',
  'x-csrf-token',
] as const;

/**
 * Query parameter names whose values are replaced in request URLs.
 * Longer names come first so `access_token` is not left as a bare `token`.
 */
export const SENSITIVE_QUERY_PARAMS =
  /(^|[?&])(access_token|refresh_token|session_id|api_key|credit_card|token|secret|password|code|otp|auth|pwd|key)=[^&]*/gi;

/**
 * Deep-redacts nested secrets and PII on the event surfaces that carry
 * caller data. Replaces each field with a clone. Grouping fields
 * (filename, module, release, fingerprint) are left intact by the redactor.
 */
export function scrubEventDeep(event: SentryEvent): void {
  if (typeof event.message === 'string') {
    event.message = redactSensitiveString(event.message);
  }
  if (event.logentry) {
    event.logentry = redactSensitiveValue(event.logentry);
  }
  if (event.exception) {
    event.exception = redactSensitiveValue(event.exception);
  }
  if (event.extra) {
    event.extra = redactSensitiveValue(event.extra);
  }
  if (event.contexts) {
    event.contexts = redactSensitiveValue(event.contexts);
  }
  if (event.request) {
    event.request = redactSensitiveValue(event.request);
  }
}
