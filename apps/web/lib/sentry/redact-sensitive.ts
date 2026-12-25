/**
 * Deep Redaction for Sensitive Values in Sentry Events
 *
 * `captureError(message, error, context)` spreads arbitrary caller context
 * into `Sentry.captureException({ extra })`, and unwrapped Drizzle errors
 * carry bound `query`/`params`. The shared `scrubPii` `beforeSend` hook
 * previously redacted only well-known top-level fields (user, headers,
 * URL), so nested secrets and PII survived anywhere else on the event.
 *
 * This module is the pure sanitizer: deterministic, no I/O, no logging of
 * data, never throws, cycle-safe, and depth-bounded. `scrubPii` binds it
 * to the Sentry event surfaces (exception/messages/logentry/extra/
 * contexts/request), so every `beforeSend` path applies it last.
 *
 * Redaction rules:
 * - Sensitive keys (case-insensitive, any naming style) are replaced with
 *   `REDACTED` regardless of value shape. Bare `key`, `session`, `address`,
 *   and `card` are not enough — those words also name diagnostics — so they
 *   redact only next to a secret or personal qualifier (`apiKey`,
 *   `sessionId`, `ip_address`, `creditCard`).
 * - Grouping fields (`filename`, `module`, `release`, `sha`, `fingerprint`)
 *   are copied through. Wiping them collapses Sentry issue grouping.
 * - Token-like string values (JWT, Bearer, provider key prefixes, opaque
 *   secrets, emails, phone-shaped numbers) are replaced whole or scrubbed
 *   as substrings inside longer strings. A 40-char hex git SHA and any
 *   path or module specifier are not opaque secrets.
 * - Everything else — error paths, diagnostics, counts — passes through.
 *
 * @module lib/sentry/redact-sensitive
 * @see {@link ./config.ts} - `scrubPii` applies this to every event.
 */

/** Replacement for redacted values. Same placeholder the header scrub uses. */
const REDACTED_WORD = 'Filtered';
export const REDACTED = `[${REDACTED_WORD}]`;

/** Upper bound on redaction depth; deeper structures are fully redacted. */
const MAX_REDACTION_DEPTH = 12;

/**
 * Key fragments (after camelCase splitting and separator removal) that mark
 * a value as sensitive on their own. Checked case-insensitively.
 *
 * Bare `key`, `session`, `address`, and `card` are intentionally absent:
 * they also name cache keys, session diagnostics, code addresses, and
 * non-payment cards. Those redact only with a qualifier below.
 */
const SENSITIVE_KEY_WORDS = new Set([
  'authorization',
  'cookie',
  'cookies',
  'token',
  'tokens',
  'password',
  'passwd',
  'pwd',
  'onetimepassword',
  'otp',
  'secret',
  'secrets',
  'credential',
  'credentials',
  'email',
  'emails',
  'phone',
  'phonenumber',
  'telephone',
  'ssn',
  'creditcard',
  'cardnumber',
  'cvc',
  'cvv',
  'firstname',
  'lastname',
  'fullname',
  'dob',
  'dateofbirth',
  'birthdate',
  'sessionid',
]);

/** `key` redacts only beside one of these (`apiKey`, `x-api-key`). */
const KEY_QUALIFIERS = new Set([
  'api',
  'release',
  'secret',
  'private',
  'access',
  'auth',
  'signing',
  'encryption',
  'client',
  'webhook',
  'stripe',
]);

/** `session` redacts only beside one of these (`sessionId`, `session_token`). */
const SESSION_QUALIFIERS = new Set(['id', 'token', 'cookie', 'secret', 'key']);

/** `address` redacts only beside one of these (`ip_address`, `streetAddress`). */
const ADDRESS_QUALIFIERS = new Set([
  'email',
  'street',
  'home',
  'mailing',
  'billing',
  'postal',
  'ip',
  'physical',
  'residential',
]);

/** `card` redacts only beside one of these (`creditCard`, `cardNumber`). */
const CARD_QUALIFIERS = new Set([
  'credit',
  'debit',
  'number',
  'cvv',
  'cvc',
  'exp',
  'expiry',
  'holder',
  'pan',
]);

/**
 * Sentry grouping identity. Values are copied unchanged so stack frames,
 * release SHAs, and fingerprints still group issues.
 */
const GROUPING_KEYS = new Set([
  'filename',
  'filepath',
  'module',
  'modulename',
  'abspath',
  'release',
  'releasesha',
  'sha',
  'fingerprint',
  'commit',
  'revision',
]);

/**
 * Whole-string checks: a value that IS one of these shapes is redacted
 * entirely instead of being substring-scrubbed.
 */
const SENSITIVE_VALUE_PATTERNS: readonly RegExp[] = [
  /^Bearer\s+\S+/i,
  /^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*$/,
  /^\S+@\S+\.\S+$/,
  /^\+?[0-9][0-9\s\-()]{7,16}$/,
  /^(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]+$/,
  /^(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]+$/,
  /^(?:sk|xai|gsk)[-_][A-Za-z0-9]{16,}$/,
];

/**
 * Substring scrubbing inside longer strings (messages, URLs, cookie
 * headers). Only these high-confidence secret/PII shapes are replaced so
 * generic diagnostics keep their useful text.
 */
const PII_SUBSTRING_PATTERN = new RegExp(
  [
    String.raw`Bearer\s+[A-Za-z0-9._~+/=-]{16,}`,
    String.raw`eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*`,
    String.raw`[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}`,
    String.raw`(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}`,
    String.raw`(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9]{16,}`,
    String.raw`(?:^|[;\s])(?:session(?:id)?|sid|access[_-]?token|refresh[_-]?token|authtoken)=\S+`,
  ].join('|'),
  'g'
);

/** Git SHA-1. Release tags use this shape; it is not an opaque secret. */
const GIT_SHA = /^[a-f0-9]{40}$/i;

/** Opaque hex secret. 40-char git SHAs are excluded by the caller. */
const OPAQUE_HEX = /^[a-f0-9]{32,}$/i;

/**
 * Opaque base64 secret. Paths and module specifiers contain `.`, `/`, or
 * `\` and are excluded by the caller so filenames are not wiped.
 */
const OPAQUE_BASE64 = /^[A-Za-z0-9+/]{40,}={0,2}$/;

/** Splits camelCase and separator-delimited keys into lowercase words. */
function keyWords(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function normalizedKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** Stack-frame, release, and fingerprint fields must survive redaction. */
function isGroupingKey(key: string): boolean {
  return GROUPING_KEYS.has(normalizedKey(key));
}

function hasWord(words: readonly string[], word: string): boolean {
  return words.includes(word);
}

function hasQualifier(
  words: readonly string[],
  qualifiers: Set<string>
): boolean {
  return words.some(word => qualifiers.has(word));
}

/** Case-insensitive sensitive-key check across naming styles. */
function isSensitiveKey(key: string): boolean {
  if (isGroupingKey(key)) return false;
  const words = keyWords(key);
  if (words.some(word => SENSITIVE_KEY_WORDS.has(word))) return true;
  if (hasWord(words, 'key') && hasQualifier(words, KEY_QUALIFIERS)) return true;
  if (hasWord(words, 'session') && hasQualifier(words, SESSION_QUALIFIERS)) {
    return true;
  }
  if (hasWord(words, 'address') && hasQualifier(words, ADDRESS_QUALIFIERS)) {
    return true;
  }
  if (hasWord(words, 'card') && hasQualifier(words, CARD_QUALIFIERS)) {
    return true;
  }
  return false;
}

function isPathOrModuleSpecifier(text: string): boolean {
  return text.includes('/') || text.includes('\\') || text.includes('.');
}

function isSensitiveStringValue(text: string): boolean {
  // Release SHAs are exactly 40 hex chars. Never treat that shape as a secret.
  if (GIT_SHA.test(text)) return false;
  if (SENSITIVE_VALUE_PATTERNS.some(pattern => pattern.test(text))) return true;
  // Filenames and module specifiers contain `.` or a slash. Opaque hex and
  // base64 rules must not wipe them.
  if (isPathOrModuleSpecifier(text)) return false;
  return OPAQUE_HEX.test(text) || OPAQUE_BASE64.test(text);
}

/**
 * Scrubs token-like and PII substrings from a string.
 * A string that is entirely a secret/PII shape becomes `REDACTED`.
 *
 * @param text - The string to scrub (message, URL, cookie header, ...)
 * @returns A scrubbed copy; the input is never mutated
 */
export function redactSensitiveString(text: string): string {
  if (isSensitiveStringValue(text)) {
    return REDACTED;
  }
  return text
    .replace(/([?&]key=)[^&\s#]+/gi, '$1' + REDACTED)
    .replace(PII_SUBSTRING_PATTERN, REDACTED);
}

/**
 * Deeply redacts sensitive keys and token-like values from an arbitrary
 * structure. Plain objects and arrays are cloned (never mutated); cycles
 * are preserved through the clone; Errors keep name/stack with a scrubbed
 * message; Dates, RegExps, and primitives pass through untouched.
 *
 * @param value - The captured value (extra, contexts, request data, ...)
 * @returns A redacted copy, or the original value for non-objects
 */
export function redactSensitiveValue<T>(value: T): T {
  return redact(value, new WeakMap(), 0) as T;
}

function redact(
  value: unknown,
  memo: WeakMap<object, unknown>,
  depth: number
): unknown {
  if (typeof value === 'string') {
    return redactSensitiveString(value);
  }
  if (
    value === null ||
    (typeof value !== 'object' && typeof value !== 'function')
  ) {
    return value;
  }
  if (value instanceof Date || value instanceof RegExp) {
    return value;
  }
  if (typeof value === 'function') {
    return value;
  }
  if (memo.has(value)) {
    return memo.get(value);
  }
  if (depth >= MAX_REDACTION_DEPTH) {
    return REDACTED;
  }

  if (Array.isArray(value)) {
    const clone: unknown[] = [];
    memo.set(value, clone);
    for (let index = 0; index < value.length; index += 1) {
      clone[index] = redact(value[index], memo, depth + 1);
    }
    return clone;
  }

  if (value instanceof Error) {
    const record = value as Error & Record<string, unknown>;
    const clone = Object.create(Object.getPrototypeOf(value)) as Error &
      Record<string, unknown>;
    memo.set(value, clone);
    for (const prop of Object.getOwnPropertyNames(record)) {
      if (isGroupingKey(prop)) {
        clone[prop] = record[prop];
        continue;
      }
      const propValue = record[prop];
      clone[prop] =
        typeof propValue === 'string'
          ? redactSensitiveString(propValue)
          : redact(propValue, memo, depth + 1);
    }
    if ('cause' in record) {
      clone.cause = redact(record.cause, memo, depth + 1);
    }
    return clone;
  }

  if (value instanceof Map) {
    const clone = new Map<unknown, unknown>();
    memo.set(value, clone);
    for (const [entryKey, entryValue] of value) {
      clone.set(
        redact(entryKey, memo, depth + 1),
        redact(entryValue, memo, depth + 1)
      );
    }
    return clone;
  }

  if (value instanceof Set) {
    const clone = new Set<unknown>();
    memo.set(value, clone);
    for (const item of value) {
      clone.add(redact(item, memo, depth + 1));
    }
    return clone;
  }

  const record = value as Record<string, unknown>;
  const clone: Record<string, unknown> = {};
  memo.set(value, clone);
  for (const key of Object.keys(record)) {
    if (isGroupingKey(key)) {
      clone[key] = record[key];
      continue;
    }
    clone[key] = isSensitiveKey(key)
      ? REDACTED
      : redact(record[key], memo, depth + 1);
  }
  return clone;
}
