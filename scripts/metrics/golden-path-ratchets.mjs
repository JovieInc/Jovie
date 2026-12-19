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
 *   node scripts/metrics/golden-path-ratchets.mjs guard   --base "$(git merge-base origin/main HEAD)"
 *
 * measure and check read DATABASE_URL through scripts/db/prod-read.mjs's
 * read-only transaction (production: Doppler jovie-web/prd). --rows takes the
 * raw aggregate row of the printed SQL captured through another read-only path
 * instead. --end is the exclusive UTC day boundary of the 28-day window and
 * defaults to today. The committed raw row reproduces a reading exactly; a
 * live rerun re-evaluates linkage, account class and activation at query time.
 * Each reading records the internal address pattern it resolved
 * (NEXT_PUBLIC_ADMIN_EMAIL_DOMAIN feeds it), and check fails on a different one.
 * guard requires an explicit --base and fails closed without one. A step may
 * move to another stage only when the new baseline names the change in
 * stageChanges: { "<step>": { "from", "to", "reason" } }.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { projections } from '../db/captain-baselines.mjs';
import { buildPsqlArgs, READ_ONLY_PGOPTIONS } from '../db/prod-read.mjs';
import {
  activationSql,
  alias,
  BUCKETS,
  conversionSql,
  fail,
  loadPredicates,
  read,
  STEP_MARKERS,
  transitions,
  validateRow,
  windowFor,
} from './golden-path-ratchets-sql.mjs';

export {
  parseGoldenPathSteps,
  SOURCES,
  STEP_MARKERS,
  validateRow,
  WINDOW_DAYS,
} from './golden-path-ratchets-sql.mjs';

// @queue-drift-baseline {"baseline":"docs/metrics/golden-path-step-conversion-baseline.json","semantic":"combine-safe"}
// @queue-drift-baseline {"baseline":"docs/metrics/activation-rate-baseline.json","semantic":"combine-safe"}

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
export const Z_95 = 1.959963984540054;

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

/**
 * @typedef {object} MeasureOptions
 * @property {string} [end] exclusive UTC day boundary, YYYY-MM-DD
 * @property {Record<string, unknown>} [rows] raw aggregate row captured elsewhere
 * @property {string} [root] repository root to read predicates from
 * @property {string} [pattern] internal address SQL pattern override
 * @property {(sql: string) => Record<string, unknown>} [query]
 */

/** @param {string} row @param {string} [end] @param {MeasureOptions} [options] */
export async function sqlFor(row, end, options = {}) {
  if (!ROWS[row]) fail(`--row must be conversion or activation, got ${row}`);
  const predicates = await loadPredicates(options.root, options.pattern);
  const window = windowFor(end);
  const sql =
    row === 'conversion'
      ? conversionSql(predicates, window)
      : activationSql(predicates, window);
  projections(sql);
  return { sql, window, internalPattern: predicates.internalPattern };
}

export function rate(successes, trials) {
  return {
    successes,
    trials,
    rate: trials > 0 ? Number((successes / trials).toFixed(6)) : null,
  };
}

export function conversionReading(counts, window, internalAddressPattern) {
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
    internalAddressPattern,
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

export function activationReading(counts, window, internalAddressPattern) {
  const excluded = suffix => ({
    accountClass: counts[`excluded_account_class_${suffix}`],
    addressRule: counts[`excluded_address_rule_${suffix}`],
    deleted: counts[`excluded_deleted_${suffix}`],
  });
  return {
    schema: ROWS.activation.schema,
    window,
    internalAddressPattern,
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

/**
 * @typedef {object} RatchetResult
 * @property {string} key
 * @property {string} status pass | unbaselined | regression
 * @property {string} [reason] structural regression: lost producer, remap, pattern
 * @property {string} [detail] rate regression detail, e.g. population vanished
 * @property {string} [from] previous stage of a remapped step
 * @property {string} [to] new stage of a remapped step
 * @property {number | null} [baseline]
 * @property {number | null} [rate]
 * @property {number} [successes]
 * @property {number} [trials]
 * @property {number | null} [upper95]
 */

/**
 * Compare a new reading with the baseline reading; never with the target.
 * @returns {RatchetResult[]}
 */
export function evaluate(baseline, reading) {
  if (baseline.schema !== reading.schema)
    fail('Reading and baseline schemas differ');
  const current = rates(reading);
  /** @type {RatchetResult[]} */
  const results = Object.entries(rates(baseline)).map(([key, floor]) => {
    const now = current[key];
    if (!now)
      return { key, status: 'regression', reason: 'no longer measured' };
    const upper = wilsonUpper(now.successes, now.trials);
    let status = 'pass';
    let detail;
    if (floor.rate === null) status = 'unbaselined';
    else if (now.trials === 0) {
      status = 'regression';
      detail = 'population vanished';
    } else if (upper < floor.rate) status = 'regression';
    return {
      key,
      status,
      ...(detail ? { detail } : {}),
      baseline: floor.rate,
      rate: now.rate,
      successes: now.successes,
      trials: now.trials,
      upper95: upper === null ? null : Number(upper.toFixed(6)),
    };
  });
  if (baseline.internalAddressPattern !== reading.internalAddressPattern) {
    results.push({
      key: 'internalAddressPattern',
      status: 'regression',
      reason: 'internal address pattern differs from the baseline',
    });
  }
  if (reading.schema === ROWS.conversion.schema) {
    const measured = new Map(
      reading.steps.filter(step => step.stage).map(s => [s.step, s.stage])
    );
    for (const step of baseline.steps.filter(item => item.stage)) {
      const stage = measured.get(step.step);
      if (!stage) {
        results.push({
          key: step.step,
          status: 'regression',
          reason: 'step lost its producer',
        });
      } else if (stage !== step.stage) {
        results.push({
          key: step.step,
          status: 'regression',
          reason: 'stage remapped',
          from: step.stage,
          to: stage,
        });
      }
    }
  }
  return results;
}

const explicitRemap = (next, result) => {
  const change = next.stageChanges?.[result.key];
  return (
    change?.from === result.from &&
    change?.to === result.to &&
    typeof change.reason === 'string' &&
    change.reason.trim().length >= 10
  );
};

/**
 * A baseline may only rise: no lowered rate, no dropped step or rate, and no
 * stage remap unless stageChanges names it. A pattern change is a visible
 * re-baseline, still bound by the no-lower rule.
 */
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
    if (result.key === 'internalAddressPattern') continue;
    if (result.reason === 'stage remapped') {
      if (explicitRemap(next, result)) continue;
      fail(
        `Baseline remaps ${result.key} from ${result.from} to ${result.to}; name it in stageChanges`
      );
    }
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

/** @param {string} row @param {MeasureOptions} [options] */
export async function measure(
  row,
  { end, rows, root, pattern, query = queryDatabase } = {}
) {
  const { sql, window, internalPattern } = await sqlFor(row, end, {
    root,
    pattern,
  });
  const counts = validateRow(sql, rows ?? query(sql));
  const build = row === 'conversion' ? conversionReading : activationReading;
  return { raw: counts, reading: build(counts, window, internalPattern) };
}

const runGit = (...cmd) =>
  execFileSync('git', cmd, { cwd: ROOT, encoding: 'utf8' }).trim();

/**
 * Guard every committed baseline against the same file at an explicit base.
 * A default such as HEAD^1 lets a second commit hide a lowered baseline.
 * @param {string | undefined} base
 * @param {{ git?: (...cmd: string[]) => string, readFile?: (file: string) => string }} [io]
 */
export function guardBaselines(base, { git = runGit, readFile = read } = {}) {
  if (!base)
    fail(
      'guard needs --base <ref>, e.g. --base "$(git merge-base origin/main HEAD)"'
    );
  const commit = git('rev-parse', '--verify', `${base}^{commit}`);
  for (const { baseline } of Object.values(ROWS)) {
    const previous = git('ls-tree', '--name-only', commit, '--', baseline)
      ? JSON.parse(git('show', `${commit}:${baseline}`))
      : undefined;
    guard(JSON.parse(readFile(baseline)), previous);
  }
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
    guardBaselines(opts.base);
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
