/**
 * Email utility functions for consistent email handling across the application.
 *
 * This module consolidates email normalization logic that was previously
 * duplicated across multiple files (waitlist route, auth gate, etc.).
 */

/**
 * Normalize email addresses for consistent storage and comparison.
 *
 * Normalization rules:
 * - Trim leading/trailing whitespace
 * - Convert to lowercase
 *
 * This ensures case-insensitive email matching and prevents duplicate
 * entries with different casing (e.g., "Test@Example.com" vs "test@example.com").
 *
 * @param email - Raw email address from user input
 * @returns Normalized email address
 *
 * @example
 * normalizeEmail('  TEST@EXAMPLE.COM  ') // returns 'test@example.com'
 * normalizeEmail('user@Domain.COM') // returns 'user@domain.com'
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const RESERVED_TEST_EMAIL_DOMAINS = [
  'example.com',
  'example.net',
  'example.org',
  'invalid',
  'localhost',
  'test',
] as const;

export function getEmailDomain(email: string): string | null {
  const normalizedEmail = normalizeEmail(email);
  const atIndex = normalizedEmail.lastIndexOf('@');

  if (atIndex === -1 || atIndex === normalizedEmail.length - 1) {
    return null;
  }

  return normalizedEmail.slice(atIndex + 1);
}

export function isReservedTestEmailDomain(domain: string): boolean {
  const normalizedDomain = domain.trim().toLowerCase();

  return RESERVED_TEST_EMAIL_DOMAINS.some(
    reservedDomain =>
      normalizedDomain === reservedDomain ||
      normalizedDomain.endsWith(`.${reservedDomain}`)
  );
}

/**
 * Synthetic canary and fixture mailboxes on jov.ie have no inbox: sends bounce,
 * burn the transactional quota and hurt sender reputation. Every one of them
 * reads its sign-in code from the verification table, never from mail.
 *
 *   - `browse-ready+...` (returning, chat-health, claim, per-run prodcert and
 *     admitted canaries);
 *   - `browse+clerk_test`, `browse-admin+clerk_test` and
 *     `browse-heavy+clerk_test`, the creator, admin and heavy-catalog
 *     dev-test fixtures. The production smoke signs in as the admin fixture
 *     for its certifications readback; before it was listed here every smoke
 *     run tried to mail it, hit the hard-bounce suppression and filed Sentry
 *     JOVIE-WEB-10N (~500 events in 9 days, none from a real artist).
 */
const SYNTHETIC_CANARY_RECIPIENT =
  /^(?:browse-ready\+[^@]+|browse(?:-admin|-heavy)?\+clerk_test)@jov\.ie$/u;

export function isSyntheticCanaryRecipient(email: string): boolean {
  return SYNTHETIC_CANARY_RECIPIENT.test(normalizeEmail(email));
}

export function getEmailSendBlockReason(email: string): string | null {
  if (isSyntheticCanaryRecipient(email)) {
    return 'Recipient is a synthetic canary mailbox with no inbox';
  }

  const domain = getEmailDomain(email);

  if (!domain) {
    return null;
  }

  if (isReservedTestEmailDomain(domain)) {
    return `Recipient domain ${domain} is reserved for testing`;
  }

  return null;
}

// ============================================================================
// Internal / test account detection
//
// Company reads (e.g. Summer revenue + cohorts, JOV-6673) must only count real
// external customers. Team inboxes live on jov.ie (and any configured admin
// domain); explicit fixture domains and provisioning tags mark synthetic
// accounts. Keep the JS classifier and INTERNAL_ACCOUNT_EMAIL_SQL_PATTERN in sync — the SQL copy
// is a POSIX ERE used by Postgres `~*` queries where per-row JS filtering
// would break aggregate counts.
// ============================================================================

/**
 * Domains whose accounts are always internal, never customers. The admin
 * email domain mirrors NEXT_PUBLIC_ADMIN_EMAIL_DOMAIN (same default as
 * `constants/domains.ts`); it is read from env directly so this module stays
 * dependency-free for test mocks.
 */
const INTERNAL_ACCOUNT_EMAIL_DOMAINS = [
  'jov.ie',
  // The founder's personal domain: his dogfood creator accounts are not customers.
  'timwhite.co',
  (process.env.NEXT_PUBLIC_ADMIN_EMAIL_DOMAIN || 'jov.ie').trim().toLowerCase(),
] as const;

/**
 * True for an address on a domain only we can receive mail on. Unlike
 * `isInternalOrTestAccountEmail` it ignores tags such as `+e2e`, which anyone
 * can type. It proves nothing until the address itself is verified.
 */
export function isCompanyDomainEmail(email: string): boolean {
  const [, domain] = /@([^@]+)$/.exec(normalizeEmail(email)) ?? [];
  if (!domain) return false;
  return INTERNAL_ACCOUNT_EMAIL_DOMAINS.some(
    own => domain === own || domain.endsWith(`.${own}`)
  );
}

/**
 * The founder's own domain (the entry above). Its catch-all mailbox is the
 * founder's, so only he can receive a sign-in code sent to an address on it.
 */
export const FOUNDER_EMAIL_DOMAIN = INTERNAL_ACCOUNT_EMAIL_DOMAINS[1];

/** The founder's base local part; dogfood mailboxes are `<this>+dogfood…`. */
export const FOUNDER_EMAIL_LOCAL_PART = 't' as const;

/**
 * Dogfood/QA mailbox domains (JOV-7362). Accounts on these domains are created
 * exclusively for internal dogfooding and QA (e.g. `*@test.jovie.com` E2E and
 * auth-surface QA accounts) and must never count as customers in cohort,
 * revenue, or growth metrics.
 */
const DOGFOOD_ACCOUNT_EMAIL_DOMAINS = ['test.jovie.com'] as const;

/** Clerk test-address tag, e.g. browse+clerk_test@jov.ie */
const CLERK_TEST_TAG_PATTERN = /\+clerk_test(\+|$)/;

/**
 * Generic provisioning tags for accounts created by harnesses and agents:
 * `+canary`, `+e2e`, `+prodcert`, `+dogfood` (optionally followed by a
 * `-`/`.`/`_`/`+` suffix such as `+e2e-run42`). A harness that can choose its
 * address should use one of these; one that cannot sends the
 * `x-jovie-account-class` header (see `lib/accounts/internal-account.ts`).
 */
export const DOGFOOD_ACCOUNT_EMAIL_TAG = 'dogfood' as const;
export const INTERNAL_ACCOUNT_EMAIL_TAGS = [
  'canary',
  'e2e',
  'prodcert',
  DOGFOOD_ACCOUNT_EMAIL_TAG,
] as const;
const INTERNAL_TAG_ALTERNATION = INTERNAL_ACCOUNT_EMAIL_TAGS.join('|');
const INTERNAL_TAG_PATTERN = new RegExp(
  `\\+(?:${INTERNAL_TAG_ALTERNATION})(?:[-+._]|$)`
);

/**
 * Synthetic dogfood principal tag (JOV-7697), e.g.
 * canary+synthetic-grokbot-run42@mail.example. The canonical roster lives in
 * `lib/synthetic/principals.ts`; any address carrying the tag is quarantined
 * from customer metrics even after its roster entry is revoked. The production
 * waitlist canary's reserved `+jovie-prod-waitlist-canary` identity is the
 * roster's `canary` actor and is quarantined the same way.
 */
export const SYNTHETIC_PRINCIPAL_EMAIL_TAG = '+synthetic-' as const;
export const PRODUCTION_CANARY_EMAIL_TAG =
  '+jovie-prod-waitlist-canary' as const;
const SYNTHETIC_PRINCIPAL_TAG_PATTERN =
  /\+synthetic-(?:[a-z0-9])|\+jovie-prod-waitlist-canary$/;

/**
 * POSIX ERE equivalent of `isInternalOrTestAccountEmail` for use in Postgres
 * `~*` filters. `users.email` is compared lowercased + case-insensitively.
 */
export const INTERNAL_ACCOUNT_EMAIL_SQL_PATTERN = [
  // Internal team domains (jov.ie + configured admin domain), incl. subdomains
  `@(.*\\.)?(${INTERNAL_ACCOUNT_EMAIL_DOMAINS.map(domain =>
    domain.replaceAll('.', '\\.')
  ).join('|')})$`,
  // Dogfood/QA mailbox domains (test.jovie.com), incl. subdomains
  `@(.*\\.)?(${DOGFOOD_ACCOUNT_EMAIL_DOMAINS.map(domain =>
    domain.replaceAll('.', '\\.')
  ).join('|')})$`,
  // Reserved/test-only domains (+ subdomains)
  '@(.*\\.)?(example\\.(com|net|org)|invalid|localhost|test)$',
  // Clerk test-address tag anywhere in the local part
  `^[^@]*\\+clerk_test(\\+[^@]*)?@`,
  // Synthetic dogfood principal tag anywhere in the local part (JOV-7697)
  '^[^@]*\\+synthetic-([a-z0-9])[^@]*@',
  '^[^@]*\\+jovie-prod-waitlist-canary@',
  // Generic harness/agent provisioning tags (+canary, +e2e, +prodcert, +dogfood)
  `^[^@]*\\+(${INTERNAL_TAG_ALTERNATION})([-+._][^@]*)?@`,
].join('|');

/**
 * True when the email belongs to an internal or test/demo account rather than
 * a real external customer: team domains (jov.ie, admin domain), dogfood/QA
 * mailbox domains (test.jovie.com), reserved test domains, Clerk `+clerk_test`
 * tags and synthetic principal `+synthetic-` tags. External names such as
 * demo@label.com or artist-public@label.com are not fixture provenance.
 */
export function isInternalOrTestAccountEmail(
  email: string | null | undefined
): boolean {
  if (!email) return false;
  const normalized = normalizeEmail(email);
  const atIndex = normalized.lastIndexOf('@');
  if (atIndex <= 0 || atIndex === normalized.length - 1) return false;

  const localPart = normalized.slice(0, atIndex);
  const domain = normalized.slice(atIndex + 1);

  if (
    [...INTERNAL_ACCOUNT_EMAIL_DOMAINS, ...DOGFOOD_ACCOUNT_EMAIL_DOMAINS].some(
      internalDomain =>
        domain === internalDomain || domain.endsWith(`.${internalDomain}`)
    )
  ) {
    return true;
  }

  if (isReservedTestEmailDomain(domain)) return true;

  return (
    CLERK_TEST_TAG_PATTERN.test(localPart) ||
    SYNTHETIC_PRINCIPAL_TAG_PATTERN.test(localPart) ||
    INTERNAL_TAG_PATTERN.test(localPart)
  );
}

// ============================================================================
// Test-profile owner detection (public hiding + cleanup)
//
// Narrower than `isInternalOrTestAccountEmail`: plain team inboxes
// (tim@jov.ie, anyone@timwhite.co) are real internal people whose profiles stay
// public. Only addresses that are provably synthetic match. This is the ONE
// classifier for "test profile": the public route, sitemap/discovery/search
// filters and the cleanup script all call it.
//
// Patterns (each exact; a plain real address never matches):
//   1. reserved test domains (example.com/net/org, .invalid, .localhost, .test)
//   2. the dogfood mailbox domain test.jovie.com (+ subdomains)
//   3. Clerk test tag `+clerk_test` (followed by `+` or end of local part), on
//      ANY provider: Clerk only mints that tag for test-mode accounts
//   4. `+synthetic-<x>` principal tag and `+jovie-prod-waitlist-canary`
//   5. harness tags `+canary|+e2e|+prodcert|+dogfood` (optionally `-._+` suffix)
//   6. jov.ie local parts `e2e` / `browse` (optionally `-`/`+` suffix): the team
//      domain's harness mailboxes (e2e@jov.ie, browse-ready@jov.ie)
// ============================================================================

const JOV_IE_HARNESS_LOCAL_PART_PATTERN = /^(?:e2e|browse)(?:[-+]|$)/;

export function isTestProfileOwnerEmail(
  email: string | null | undefined
): boolean {
  if (!email) return false;
  const normalized = normalizeEmail(email);
  const atIndex = normalized.lastIndexOf('@');
  if (atIndex <= 0 || atIndex === normalized.length - 1) return false;
  const localPart = normalized.slice(0, atIndex);
  const domain = normalized.slice(atIndex + 1);

  if (isReservedTestEmailDomain(domain)) return true;
  if (
    DOGFOOD_ACCOUNT_EMAIL_DOMAINS.some(
      d => domain === d || domain.endsWith(`.${d}`)
    )
  ) {
    return true;
  }
  if (
    CLERK_TEST_TAG_PATTERN.test(localPart) ||
    SYNTHETIC_PRINCIPAL_TAG_PATTERN.test(localPart) ||
    INTERNAL_TAG_PATTERN.test(localPart)
  ) {
    return true;
  }
  return (
    domain === 'jov.ie' && JOV_IE_HARNESS_LOCAL_PART_PATTERN.test(localPart)
  );
}

/**
 * POSIX ERE twin of `isTestProfileOwnerEmail` for Postgres `~*` prefilters.
 * Callers MUST re-check each candidate row with the JS classifier before
 * mutating; a parity test pins the two together.
 */
export const TEST_PROFILE_OWNER_EMAIL_SQL_PATTERN = [
  '@(.*\\.)?(example\\.(com|net|org)|invalid|localhost|test)$',
  `@(.*\\.)?(${DOGFOOD_ACCOUNT_EMAIL_DOMAINS.map(d => d.replaceAll('.', '\\.')).join('|')})$`,
  '^[^@]*\\+clerk_test(\\+[^@]*)?@',
  '^[^@]*\\+synthetic-([a-z0-9])[^@]*@',
  '^[^@]*\\+jovie-prod-waitlist-canary@',
  `^[^@]*\\+(${INTERNAL_TAG_ALTERNATION})([-+._][^@]*)?@`,
  '^(e2e|browse)([-+][^@]*)?@jov\\.ie$',
].join('|');

/**
 * Reporting cohort for events that may not carry a durable user id. Unknown
 * principals stay unattributed instead of being optimistically counted as
 * customers; this keeps synthetic traffic out of customer-only metrics.
 */
export const ACCOUNT_METRIC_COHORTS = [
  'customer',
  'synthetic',
  'unattributed',
] as const;

export type AccountMetricCohort = (typeof ACCOUNT_METRIC_COHORTS)[number];

export function getAccountMetricCohort(
  email: string | null | undefined
): AccountMetricCohort {
  if (!email?.trim()) return 'unattributed';
  return isInternalOrTestAccountEmail(email) ? 'synthetic' : 'customer';
}
