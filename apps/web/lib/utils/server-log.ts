import { redactSensitiveString } from '@/lib/sentry/redact-sensitive';
import messages from './server-log-messages.json';

type Level = 'info' | 'warn' | 'error';

// Only reviewed literals may cross the runtime log boundary. Redaction alone
// cannot distinguish ordinary provider text or a SQL parameter from a label.
const labels = new Set<string>([
  ...messages,
  'trial_activation_failed',
  'trial_activation_user_missing',
  'trial_fields_unavailable',

  'test-account-cleanup: run',
  'test-account-cleanup: failed',
  'test-account-cleanup: repair unfiled',
  'test-account-lease: created',
  'test-account-lease: released',
  'canary-reset: completed',
  'synthetic-passage-token: denied',
  'synthetic-passage-token: denied: disabled',
  'synthetic-passage-token: denied: rate limit',
  'synthetic-passage-token: denied: no redis',
  'synthetic-passage-token: denied: replay',
  'synthetic-passage-token: denied: store error',
  'synthetic-passage-token: granted',
  'auth: new account denied',
  'auth: dogfood account admitted',
  'auth: email OTP send',
  'ai-receipt',
  'ai-failover',
  'crm_network_metric',
  'summer_admission_failed',
  'summer_pin_invalid',
  'summer_turn_error',
  'summer_turn_repair_filed',
  'summer_turn_repair_unfiled',
  'catalog-scan: Background scan failed',
  'catalog-scan: Auto-scan after match confirm failed',
  'Sentry unavailable',
  'Sentry delivery failed',
  'Analytics delivery failed',
  'Fallback executed',
]);
const scopes = new Set([
  'test-account-cleanup',
  'test-account-lease',
  'catalog-scan',
  'auth',
  'canary-reset',
  'synthetic-passage-token',
  'UTM',
  'profile-service',
  'approve',
  'auto-approve',
  'discovery',
  'qualify',
  'routing',
  'enrich',
  'Statsig',
  'public-smart-link',
  'chat-conversation',
  'chat/turns',
  'dev-test-auth',
  'EmailCodeAuthForm',
  'auth/start',
  'fal-analysis',
  'public-profile',
  'health/env',
  'health/db',
  'health/db/performance',
  'health/comprehensive',
  'chat-messages',
  'reject',
  'llms-txt',
  'pipeline',
  'error-tracking',
  'summer',
  'ai',
  'metrics',
]);
const reasons = new Set([
  'email_unverified',
  'no_active_invitation',
  'founder_dogfood_mailbox',
  'sent',
  'skipped_test_email',
  'failed',
  'malformed',
  'bad_signature',
  'expired',
  'not_yet_valid',
  'ttl_too_long',
  'wrong_scope',
  'not_canary',
  'credit',
  'error',
  'breaker',
  'gateway',
  'workers-ai',
  'long-lived',
  'ephemeral',
  'sign-in',
  'email-verification',
  'forget-password',
  'change-email',
]);
const classes = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'URIError',
  'AggregateError',
  'AbortError',
  'TimeoutError',
  'ZodError',
  'APIError',
  'StripeError',
  'StripeInvalidRequestError',
  'PostgresError',
  'DrizzleQueryError',
  'SummerPinInvalidError',
]);
const codes = new Set([
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ENOENT',
  '23505',
  '23503',
  '40001',
  '42P01',
  '57014',
  'summer_pin_invalid',
  'card_declined',
  'resource_missing',
  'rate_limit',
]);
const fields = [
  'count',
  'total',
  'attempt',
  'attempts',
  'durationMs',
  'elapsedMs',
  'status',
  'statusCode',
  'retryable',
  'success',
  'ok',
  'errors',
  'critical',
  'warnings',
  'failed',
  'processed',
  'skipped',
  'created',
  'updated',
  'remaining',
  'limit',
  'batchSize',
  'results',
  'startIndex',
  'approved',
  'rejected',
  'discovered',
  'qualified',
  'removed',
  'matched',
  'leasesClosed',
  'skippedBilling',
  'skippedUploads',
  'skippedOpenClaimCard',
  'grantsEnded',
  'legacyAwaitingReview',
  'internal',
  'claims',
  'profiles',
  'deleteChatConversations',
  'deleteSuggestedActions',
  'resetBilling',
  'open',
  'inputTokens',
  'outputTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
  'cacheHitRatio',
  'total_contacts',
  'distinct_people',
  'key_drift_count',
  'fundraising_people',
  'launch_people',
  'hiring_people',
  'customer_people',
  'purpose_and_source_tagged',
  'network_segment',
];

const repeats = new Map<string, number>();
let resetAt = 0;
let lines = 0;

function admit(key: string) {
  const now = Date.now();
  if (now >= resetAt) {
    repeats.clear();
    lines = 0;
    resetAt = now + 60_000;
  }
  const count = repeats.get(key) ?? 0;
  if (count >= 10 || lines >= 200) return false;
  repeats.set(key, count + 1);
  lines++;
  return true;
}

function metadata(payload: unknown) {
  const data: Record<string, number | boolean | string> = {};
  if (!payload || typeof payload !== 'object') return data;
  const source = payload as Record<string, unknown>;
  const error =
    payload instanceof Error ? payload : (source.error ?? source.err);
  if (error instanceof Error) {
    const { name } = error;
    data.errorClass =
      typeof name === 'string' && classes.has(name) ? name : 'Error';
    const code = 'code' in error ? error.code : undefined;
    if (typeof code === 'string' && codes.has(code)) data.code = code;
  }
  if (payload instanceof Error) return data;
  for (const key of fields) {
    const value = source[key];
    if (
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value))
    )
      data[key] = value;
  }
  for (const key of [
    'reason',
    'outcome',
    'provider',
    'from',
    'to',
    'lifetime',
    'type',
  ]) {
    const value = source[key];
    if (typeof value === 'string' && reasons.has(value)) data[key] = value;
  }
  return data;
}

// Shared logger and error tracking also run in client components. Keep the
// browser guard literal so Next can remove the call and its dependencies.
export function writeServerLog(
  level: Level,
  message: unknown,
  payload?: unknown,
  scope?: string,
  write?: (line: string) => void
) {
  if (typeof window !== 'undefined' || typeof process === 'undefined') return;
  try {
    if (!write && !process.stderr?.write) return;
    // Legacy calls prefix their static label with a bracketed scope.
    // Match the entire normalized label before using any part of it.
    const tag =
      typeof message === 'string' && message.length <= 256
        ? message.match(/^\[(.+?)\] (.*)$/u)
        : null;
    const candidate = tag
      ? `${tag[1]?.replace(/\[(proposalId|runId)\]/gu, ':$1')}: ${tag[2]}`
      : message;
    const known = typeof candidate === 'string' && labels.has(candidate);
    const label = known
      ? redactSensitiveString(tag ? String(message) : candidate)
      : 'Server event';
    const prefix = tag?.[1] ?? label.split(': ', 1)[0];
    const area =
      scope && scopes.has(scope)
        ? scope
        : known && prefix && (tag || scopes.has(prefix))
          ? prefix
          : 'server';
    const data = metadata(payload);
    if (!admit(JSON.stringify([level, area, label, data.reason, data.outcome])))
      return;
    const line =
      JSON.stringify({ level, scope: area, message: label, ...data }) + '\n';
    if (write) write(line);
    else process.stderr.write(line);
  } catch {
    // A broken stream or hostile getter must never replace the original failure.
  }
}
