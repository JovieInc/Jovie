/**
 * SQL for the Golden Path ratchets (scripts/metrics/golden-path-ratchets.mjs):
 * the step map, the app predicates read from source, and the read-only
 * aggregate queries. Nothing here touches a database.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { projections } from '../db/captain-baselines.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
export const WINDOW_DAYS = 28;
export const Z_95 = 1.959963984540054;

export const SOURCES = Object.freeze({
  steps: 'apps/web/lib/ovie/certifications/golden-path-status.ts',
  activation: 'apps/web/lib/activation/admitted-activation.ts',
  internalAccount: 'apps/web/lib/accounts/internal-account.ts',
  signups: 'apps/web/lib/analytics/business-kpi-sql.ts',
  syntheticTraffic: 'apps/web/lib/acquisition/synthetic-traffic.ts',
  email: 'apps/web/lib/utils/email.ts',
});

/** Each GOLDEN_PATH_STEPS id and the journey stage that records it. */
export const STEP_MARKERS = Object.freeze([
  {
    step: 'outreach',
    stage: null,
    gap: 'no producer records an outreach send on a journey',
  },
  { step: 'claim-landing', stage: 'claim-link-open' },
  { step: 'start', stage: 'start' },
  {
    step: 'qualify-chat',
    stage: null,
    gap: 'only anonymous artist_signup/qualified events exist, which cannot exclude synthetic traffic',
  },
  { step: 'profile-reveal', stage: 'catalog-preview' },
  { step: 'claim-decision', stage: 'claimed' },
  { step: 'upgrade', stage: 'upgrade-viewed' },
  { step: 'hosted-test-checkout', stage: 'checkout' },
  { step: 'paid-value', stage: 'paid' },
  {
    step: 'first-use',
    stage: null,
    gap: 'no first-use journey stage: profile-live (written by the checkout-session route) records a paid profile going public, not first use, and has 0 production rows ever; the only first-use producer is the anonymous first_value beacon, which cannot exclude synthetic traffic',
  },
]);

export const BUCKETS = Object.freeze([
  'customer',
  'excluded_internal',
  'excluded_deleted',
  'excluded_unlinked',
  'excluded_synthetic',
]);

export function fail(message) {
  throw new Error(message);
}

export function read(relative, root = ROOT) {
  return readFileSync(path.join(root, relative), 'utf8');
}

const squash = text => text.replace(/\s+/g, ' ').trim();
export const literal = value => `'${String(value).replaceAll("'", "''")}'`;
export const alias = step => step.replaceAll('-', '_');

/** The GOLDEN_PATH_STEPS literal, in order. */
export function parseGoldenPathSteps(source) {
  const block = /GOLDEN_PATH_STEPS\s*=\s*\[([\s\S]*?)\]\s*as const/u.exec(
    source
  );
  return block ? [...block[1].matchAll(/'([a-z-]+)'/gu)].map(m => m[1]) : [];
}

export function template(source, pattern, label) {
  const match = pattern.exec(source);
  if (!match) fail(`Cannot read ${label} from source; update the parser.`);
  return match[1];
}

export function substitute(text, values, label) {
  let out = text;
  for (const [name, value] of Object.entries(values)) {
    out = out.replaceAll(`\${${name}}`, () => value);
  }
  if (out.includes('${')) fail(`Unhandled interpolation in ${label}`);
  return squash(out);
}

/**
 * App predicates rendered for raw SQL, read from source. The internal address
 * pattern is imported so it resolves exactly as the app does (including
 * NEXT_PUBLIC_ADMIN_EMAIL_DOMAIN).
 */
/**
 * @param {string} [root]
 * @param {string} [pattern]
 */
export async function loadPredicates(root = ROOT, pattern) {
  const internalPattern =
    pattern ??
    (await import(pathToFileURL(path.join(root, SOURCES.email)).href))
      .INTERNAL_ACCOUNT_EMAIL_SQL_PATTERN;
  if (typeof internalPattern !== 'string' || !internalPattern) {
    fail('INTERNAL_ACCOUNT_EMAIL_SQL_PATTERN unavailable');
  }
  const activated = template(
    read(SOURCES.activation, root),
    /export function activatedUserSql\([^)]*\): SQL \{[\s\S]*?return drizzleSql`([^`]*)`;\s*\}/u,
    'activatedUserSql'
  );
  const external = template(
    read(SOURCES.internalAccount, root),
    /export function externalAccountSql\([\s\S]*?\): SQL \{\s*return drizzleSql`([^`]*)`;/u,
    'externalAccountSql'
  );
  const signups = template(
    read(SOURCES.signups, root),
    /export function signupsSql\([^)]*\): SQL \{\s*return drizzleSql`([^`]*)`;/u,
    'signupsSql'
  );
  const synthetic = read(SOURCES.syntheticTraffic, root);
  const fixture = template(
    synthetic,
    /export const SYNTHETIC_FIXTURE_LANDING =\s*'((?:\\.|[^'\\])*)'/u,
    'SYNTHETIC_FIXTURE_LANDING'
  ).replace(/\\(.)/gu, '$1');
  const real = template(
    synthetic,
    /realJourneyJFragment \?\?= drizzleSql`([^`]*)`/u,
    'realJourneyJ'
  );
  const external2 = (email, accountClass) =>
    substitute(
      external,
      {
        email,
        accountClass,
        INTERNAL_ACCOUNT_EMAIL_SQL_PATTERN: literal(internalPattern),
      },
      'externalAccountSql'
    );
  return {
    internalPattern,
    activated: userId =>
      substitute(activated, { userId, window: '' }, 'activatedUserSql'),
    external: external2,
    signups: (deletedAt, email, accountClass) =>
      substitute(
        signups,
        {
          deletedAt,
          'externalAccountSql(email, accountClass)': external2(
            email,
            accountClass
          ),
        },
        'signupsSql'
      ),
    realJourney: substitute(
      real,
      { SYNTHETIC_FIXTURE_LANDING: literal(fixture) },
      'realJourneyJ'
    ),
  };
}

/** Window [end - 28 days, end) on UTC day boundaries. */
export function windowFor(end = new Date().toISOString().slice(0, 10)) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(end)) {
    fail(`--end must be YYYY-MM-DD, got ${end}`);
  }
  const endAt = new Date(`${end}T00:00:00.000Z`);
  if (Number.isNaN(endAt.getTime()) || endAt.toISOString().slice(0, 10) !== end)
    fail(`Invalid date ${end}`);
  const startAt = new Date(endAt.getTime() - WINDOW_DAYS * 86_400_000);
  return {
    days: WINDOW_DAYS,
    start: startAt.toISOString(),
    end: endAt.toISOString(),
  };
}

const sqlTime = iso => literal(iso.replace('T', ' ').replace(/\.000Z$/u, ''));

export function transitions() {
  return STEP_MARKERS.slice(1).map((to, index) => ({
    from: STEP_MARKERS[index],
    to,
  }));
}

export function conversionSql(predicates, window) {
  const real = `(${predicates.realJourney})`;
  const linked = 'u.id IS NOT NULL';
  const customer = predicates.signups(
    'u.deleted_at',
    'u.email',
    'u.account_class'
  );
  const external = predicates.external('u.email', 'u.account_class');
  const bucket = {
    customer: `${real} AND ${linked} AND ${customer}`,
    excluded_internal: `${real} AND ${linked} AND u.deleted_at IS NULL AND NOT ${external}`,
    excluded_deleted: `${real} AND ${linked} AND u.deleted_at IS NOT NULL`,
    excluded_unlinked: `${real} AND u.id IS NULL`,
    excluded_synthetic: `NOT ${real}`,
  };
  const has = stage =>
    `EXISTS (SELECT 1 FROM acquisition_journey_stages s WHERE s.acquisition_id = j.id AND s.stage = ${literal(stage)})`;
  const columns = BUCKETS.map(
    name => `count(*) FILTER (WHERE ${bucket[name]}) AS journeys_${name}`
  );
  for (const marker of STEP_MARKERS.filter(item => item.stage)) {
    for (const name of BUCKETS) {
      columns.push(
        `count(*) FILTER (WHERE ${bucket[name]} AND ${has(marker.stage)}) AS ${alias(marker.step)}_${name}`
      );
    }
  }
  for (const { from, to } of transitions()) {
    if (!from.stage || !to.stage) continue;
    columns.push(
      `count(*) FILTER (WHERE ${bucket.customer} AND ${has(from.stage)} AND ${has(to.stage)}) AS ${alias(from.step)}_to_${alias(to.step)}_customer`
    );
  }
  return [
    'SELECT',
    columns.map(column => `  ${column}`).join(',\n'),
    'FROM acquisition_journeys j',
    'LEFT JOIN users u ON u.id = j.user_id',
    'WHERE j.consent_revoked_at IS NULL',
    `  AND j.captured_at >= ${sqlTime(window.start)}`,
    `  AND j.captured_at < ${sqlTime(window.end)}`,
  ].join('\n');
}

export function activationSql(predicates, window) {
  const signups = predicates.signups(
    'u.deleted_at',
    'u.email',
    'u.account_class'
  );
  const activated = predicates.activated('u.id');
  const external = predicates.external('u.email', 'u.account_class');
  const internalAddress = `u.deleted_at IS NULL AND u.account_class IS NULL AND NOT ${external}`;
  const accountClass = 'u.deleted_at IS NULL AND u.account_class IS NOT NULL';
  const deleted = 'u.deleted_at IS NOT NULL';
  const columns = [];
  for (const [suffix, scope] of [
    ['28d', `u.created_at >= ${sqlTime(window.start)}`],
    ['all', null],
  ]) {
    const and = clause => (scope ? `${clause} AND ${scope}` : clause);
    columns.push(
      `count(*) FILTER (WHERE ${and(signups)}) AS signups_${suffix}`,
      `count(*) FILTER (WHERE ${and(`${signups} AND ${activated}`)}) AS activated_${suffix}`,
      `count(*) FILTER (WHERE ${and(accountClass)}) AS excluded_account_class_${suffix}`,
      `count(*) FILTER (WHERE ${and(internalAddress)}) AS excluded_address_rule_${suffix}`,
      `count(*) FILTER (WHERE ${and(deleted)}) AS excluded_deleted_${suffix}`
    );
  }
  return [
    'SELECT',
    columns.map(column => `  ${column}`).join(',\n'),
    'FROM users u',
    `WHERE u.created_at < ${sqlTime(window.end)}`,
  ].join('\n');
}

/** The raw aggregate row must carry exactly the SQL's projections as counts. */
export function validateRow(sql, row) {
  const names = projections(sql);
  if (!row || Object.getPrototypeOf(row) !== Object.prototype)
    fail('Row must be a plain object');
  if (Object.keys(row).sort().join() !== [...names].sort().join()) {
    fail('Row keys do not match the SQL projections');
  }
  const counts = {};
  for (const name of names) {
    const value = Number(row[name]);
    if (!Number.isSafeInteger(value) || value < 0)
      fail(`Invalid count for ${name}`);
    counts[name] = value;
  }
  return counts;
}
