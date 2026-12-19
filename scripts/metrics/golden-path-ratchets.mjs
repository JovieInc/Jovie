#!/usr/bin/env node
/**
 * Golden Path step conversion and activation ratchets (JOV-17307 rows 2 and 3).
 *
 * Both rows read production aggregates only, never a row about a person, and
 * never count a test or synthetic account. The predicates are not copied: they
 * are read from the app source on every run, so the query always uses the
 * unchanged app definitions.
 *
 *   Row 2, step conversion: each of the 10 GOLDEN_PATH_STEPS
 *     (apps/web/lib/ovie/certifications/golden-path-status.ts) maps to the
 *     acquisition_journey_stages stage that records it, or to null with the
 *     reason no synthetic-safe producer exists. Population: consented journeys
 *     first captured in the window that pass realJourneyJ (probe filter) and
 *     are linked to a user in the signups population (signupsSql: not deleted,
 *     externalAccountSql). Synthetic-tagged, unlinked, internal-account and
 *     deleted-user journeys are excluded and counted per step. Conversion from
 *     step A to step B is the share of customer journeys that reached A and
 *     also reached B. (golden-path-funnel.server.ts only projects
 *     certification receipts per surface and has no user counts, so it cannot
 *     measure conversion.)
 *   Row 3, activation rate: users in the signups population created in the
 *     window whose profile finished onboarding (activatedUserSql, unchanged),
 *     over all signups created in the window, plus the same over all time.
 *     Internal accounts are excluded by account_class or by the internal
 *     address rules, deleted users by deleted_at; each exclusion is counted.
 *
 * The ratchet compares a new reading with the committed baseline, never with
 * the goal's target. A rate regresses when the 95% Wilson upper bound of the
 * new reading falls below the baseline rate, so sampling noise on small counts
 * does not fail the check while a real drop does. A null baseline rate (no
 * customer trials yet) has no floor; a step that loses its producer is a
 * regression. The guard refuses a baseline change that lowers a rate or drops
 * a measured step.
 *
 * Usage:
 *   node scripts/metrics/golden-path-ratchets.mjs sql     --row conversion|activation [--end YYYY-MM-DD]
 *   node scripts/metrics/golden-path-ratchets.mjs measure --row R [--end D] [--rows raw-row.json] [--write-baseline --source "..."]
 *   node scripts/metrics/golden-path-ratchets.mjs check   --row R [--end D] [--reading reading.json]
 *   node scripts/metrics/golden-path-ratchets.mjs guard   [--base <ref>]
 *
 * measure and check read DATABASE_URL through scripts/db/prod-read.mjs's
 * read-only transaction (production: Doppler jovie-web/prd). --rows takes the
 * raw aggregate row of the printed SQL captured through another read-only path
 * instead. --end is the exclusive UTC day boundary of the 28-day window and
 * defaults to today, so a rerun with the same --end reproduces a reading.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { projections } from '../db/captain-baselines.mjs';
import { buildPsqlArgs, READ_ONLY_PGOPTIONS } from '../db/prod-read.mjs';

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

export const ROWS = Object.freeze({
  conversion: {
    schema: 'jovie.golden-path-step-conversion/v1',
    baseline: 'docs/metrics/golden-path-step-conversion-baseline.json',
  },
  activation: {
    schema: 'jovie.activation-rate/v1',
    baseline: 'docs/metrics/activation-rate-baseline.json',
  },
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
    gap: 'no journey stage producer (profile-live has no writer)',
  },
]);

const BUCKETS = Object.freeze([
  'customer',
  'excluded_internal',
  'excluded_deleted',
  'excluded_unlinked',
  'excluded_synthetic',
]);

function fail(message) {
  throw new Error(message);
}

function read(relative, root = ROOT) {
  return readFileSync(path.join(root, relative), 'utf8');
}

const squash = text => text.replace(/\s+/g, ' ').trim();
const literal = value => `'${String(value).replaceAll("'", "''")}'`;
const alias = step => step.replaceAll('-', '_');

/** The GOLDEN_PATH_STEPS literal, in order. */
export function parseGoldenPathSteps(source) {
  const block = /GOLDEN_PATH_STEPS\s*=\s*\[([\s\S]*?)\]\s*as const/u.exec(
    source
  );
  return block ? [...block[1].matchAll(/'([a-z-]+)'/gu)].map(m => m[1]) : [];
}

function template(source, pattern, label) {
  const match = pattern.exec(source);
  if (!match) fail(`Cannot read ${label} from source; update the parser.`);
  return match[1];
}

function substitute(text, values, label) {
  let out = text;
  for (const [name, value] of Object.entries(values)) {
    out = out.replaceAll(`\${${name}}`, value);
  }
  if (out.includes('${')) fail(`Unhandled interpolation in ${label}`);
  return squash(out);
}

/**
 * App predicates rendered for raw SQL, read from source. The internal address
 * pattern is imported so it resolves exactly as the app does (including
 * NEXT_PUBLIC_ADMIN_EMAIL_DOMAIN).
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

export async function sqlFor(row, end, options = {}) {
  if (!ROWS[row]) fail(`--row must be conversion or activation, got ${row}`);
  const predicates = await loadPredicates(options.root, options.pattern);
  const window = windowFor(end);
  const sql =
    row === 'conversion'
      ? conversionSql(predicates, window)
      : activationSql(predicates, window);
  projections(sql);
  return { sql, window };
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

export function rate(successes, trials) {
  return {
    successes,
    trials,
    rate: trials > 0 ? Number((successes / trials).toFixed(6)) : null,
  };
}

export function conversionReading(counts, window) {
  const excluded = prefix =>
    Object.fromEntries(
      BUCKETS.slice(1).map(name => [
        name.replace('excluded_', ''),
        counts[`${prefix}_${name}`],
      ])
    );
  return {
    schema: ROWS.conversion.schema,
    window,
    population:
      'Consented journeys first captured in the window that pass realJourneyJ and are linked to a signupsSql user (not deleted, externalAccountSql).',
    journeys: {
      customer: counts.journeys_customer,
      excluded: excluded('journeys'),
    },
    steps: STEP_MARKERS.map(marker =>
      marker.stage
        ? {
            step: marker.step,
            stage: marker.stage,
            customer: counts[`${alias(marker.step)}_customer`],
            excluded: excluded(alias(marker.step)),
          }
        : { step: marker.step, stage: null, gap: marker.gap }
    ),
    conversions: transitions().map(({ from, to }) =>
      from.stage && to.stage
        ? {
            key: `${from.step}->${to.step}`,
            ...rate(
              counts[`${alias(from.step)}_to_${alias(to.step)}_customer`],
              counts[`${alias(from.step)}_customer`]
            ),
          }
        : { key: `${from.step}->${to.step}`, unmeasured: true }
    ),
  };
}

export function activationReading(counts, window) {
  const excluded = suffix => ({
    accountClass: counts[`excluded_account_class_${suffix}`],
    addressRule: counts[`excluded_address_rule_${suffix}`],
    deleted: counts[`excluded_deleted_${suffix}`],
  });
  return {
    schema: ROWS.activation.schema,
    window,
    population:
      'Users created before the window end in the signupsSql population (not deleted, externalAccountSql); activated = activatedUserSql. 28d = created in the window; all = created before its end.',
    rates: {
      '28d': rate(counts.activated_28d, counts.signups_28d),
      all: rate(counts.activated_all, counts.signups_all),
    },
    excluded: { '28d': excluded('28d'), all: excluded('all') },
  };
}

/** Every ratcheted rate in a reading, keyed. */
export function rates(reading) {
  if (reading?.schema === ROWS.conversion.schema) {
    return Object.fromEntries(
      reading.conversions
        .filter(item => !item.unmeasured)
        .map(item => [item.key, item])
    );
  }
  if (reading?.schema === ROWS.activation.schema) return { ...reading.rates };
  return fail(`Unknown reading schema ${reading?.schema}`);
}

export function wilsonUpper(successes, trials, z = Z_95) {
  if (trials <= 0) return null;
  const p = successes / trials;
  const z2 = z * z;
  return (
    (p +
      z2 / (2 * trials) +
      z * Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials))) /
    (1 + z2 / trials)
  );
}

/** Compare a new reading with the baseline reading; never with the target. */
export function evaluate(baseline, reading) {
  if (baseline.schema !== reading.schema)
    fail('Reading and baseline schemas differ');
  const current = rates(reading);
  const results = Object.entries(rates(baseline)).map(([key, floor]) => {
    const now = current[key];
    if (!now)
      return { key, status: 'regression', reason: 'no longer measured' };
    const upper = wilsonUpper(now.successes, now.trials);
    let status = 'pass';
    if (floor.rate === null) status = 'unbaselined';
    else if (now.trials === 0) status = 'insufficient';
    else if (upper < floor.rate) status = 'regression';
    return {
      key,
      status,
      baseline: floor.rate,
      rate: now.rate,
      successes: now.successes,
      trials: now.trials,
      upper95: upper === null ? null : Number(upper.toFixed(6)),
    };
  });
  if (reading.schema === ROWS.conversion.schema) {
    const measured = new Set(
      reading.steps.filter(step => step.stage).map(step => step.step)
    );
    for (const step of baseline.steps.filter(item => item.stage)) {
      if (!measured.has(step.step)) {
        results.push({
          key: step.step,
          status: 'regression',
          reason: 'step lost its producer',
        });
      }
    }
  }
  return results;
}

/** A baseline may only rise: no lowered rate, no dropped step or rate. */
export function guard(next, previous) {
  const reading = next?.reading;
  for (const [key, item] of Object.entries(rates(reading))) {
    if (item.rate !== rate(item.successes, item.trials).rate)
      fail(`Baseline rate for ${key} does not match its counts`);
  }
  if (!previous) return;
  if (previous.reading?.schema !== reading.schema)
    fail('Baseline schema changed');
  for (const result of evaluate(previous.reading, reading)) {
    if (result.reason) fail(`Baseline drops ${result.key}: ${result.reason}`);
  }
  const now = rates(reading);
  for (const [key, floor] of Object.entries(rates(previous.reading))) {
    if (floor.rate !== null && (now[key].rate ?? -1) < floor.rate) {
      fail(`Baseline lowers ${key}: ${now[key].rate} < ${floor.rate}`);
    }
  }
}

function queryDatabase(sql) {
  const { DATABASE_URL, PATH } = process.env;
  if (!DATABASE_URL) fail('DATABASE_URL is required (or pass --rows)');
  const args = buildPsqlArgs(
    DATABASE_URL,
    `SELECT row_to_json(metrics) FROM (${sql}) AS metrics`
  );
  const result = execFileSync('psql', ['-qAt', ...args], {
    env: {
      PATH,
      PGOPTIONS: `${READ_ONLY_PGOPTIONS} -c statement_timeout=60000`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    maxBuffer: 65536,
    timeout: 90000,
  });
  return JSON.parse(result);
}

export async function measure(
  row,
  { end, rows, root, pattern, query = queryDatabase } = {}
) {
  const { sql, window } = await sqlFor(row, end, { root, pattern });
  const counts = validateRow(sql, rows ?? query(sql));
  return {
    raw: counts,
    reading:
      row === 'conversion'
        ? conversionReading(counts, window)
        : activationReading(counts, window),
  };
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) out._.push(arg);
    else if (arg === '--write-baseline') out.writeBaseline = true;
    else out[arg.slice(2)] = argv[++i];
  }
  return out;
}

const json = value => `${JSON.stringify(value, null, 2)}\n`;
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));

async function main(argv) {
  const opts = parseArgs(argv);
  const [command] = opts._;
  if (command === 'guard') {
    const git = (...cmd) =>
      execFileSync('git', cmd, { cwd: ROOT, encoding: 'utf8' }).trim();
    const base = opts.base ?? git('rev-parse', '--verify', 'HEAD^1^{commit}');
    for (const { baseline } of Object.values(ROWS)) {
      const previous = git('ls-tree', '--name-only', base, '--', baseline)
        ? JSON.parse(git('show', `${base}:${baseline}`))
        : undefined;
      guard(JSON.parse(read(baseline)), previous);
    }
    process.stdout.write('golden-path ratchets: baselines only rise\n');
    return;
  }
  const row = opts.row;
  if (!ROWS[row]) fail('--row must be conversion or activation');
  if (command === 'sql') {
    process.stdout.write(`${(await sqlFor(row, opts.end)).sql}\n`);
    return;
  }
  if (command === 'measure') {
    const result = await measure(row, {
      end: opts.end,
      rows: opts.rows ? readJson(opts.rows) : undefined,
    });
    if (opts.writeBaseline) {
      if (!opts.source) fail('--write-baseline needs --source');
      const end = result.reading.window.end.slice(0, 10);
      const baseline = {
        schema: `${ROWS[row].schema}-baseline`,
        rule: 'First reading of this row. A new reading regresses when its 95% Wilson upper bound falls below a baseline rate; the guard refuses any change that lowers a rate or drops a measured step. Never compared with the target.',
        measuredAt: new Date().toISOString(),
        source: opts.source,
        reproduce: `node scripts/metrics/golden-path-ratchets.mjs measure --row ${row} --end ${end}`,
        raw: result.raw,
        reading: result.reading,
      };
      guard(baseline);
      writeFileSync(path.join(ROOT, ROWS[row].baseline), json(baseline));
    }
    process.stdout.write(json(result.reading));
    return;
  }
  if (command === 'check') {
    const baseline = JSON.parse(read(ROWS[row].baseline));
    const reading = opts.reading
      ? readJson(opts.reading)
      : (await measure(row, { end: opts.end })).reading;
    const results = evaluate(baseline.reading, reading);
    process.stdout.write(json(results));
    if (results.some(result => result.status === 'regression'))
      process.exitCode = 1;
    return;
  }
  fail('Usage: golden-path-ratchets.mjs sql|measure|check|guard --row R');
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    process.stderr.write(`golden-path ratchets: ${error.message}\n`);
    process.exitCode = 1;
  });
}
