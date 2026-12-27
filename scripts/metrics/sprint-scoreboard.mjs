#!/usr/bin/env node
/**
 * Sprint scoreboard (JOV-17766): one daily JSON for the growth loop.
 *
 * Writes docs/metrics/sprint-scoreboard-latest.json and appends the same
 * object to docs/metrics/sprint-scoreboard-ledger.ndjson. Every row carries
 * its value, its source and the time it was measured. A row with no producer,
 * or whose producer did not answer, is unknown: value null plus the reason.
 * It is never written as zero.
 *
 * Database rows are aggregate counts read through scripts/db/prod-read.mjs's
 * read-only transaction (the captain-baselines path). The customer predicates
 * are read from the app source on every run (signupsSql, activatedUserSql,
 * externalAccountSql, freeToPaidConversionSql, paidSignupEventSql), so
 * internal, test and synthetic accounts are excluded exactly as the app and
 * the activation ratchet exclude them. Nothing about a person is read back:
 * each query returns one row of counts.
 *
 *   node scripts/metrics/sprint-scoreboard.mjs [--resolver-receipt receipt.json]
 *   node scripts/metrics/sprint-scoreboard.mjs sql      # print the queries
 *   node scripts/metrics/sprint-scoreboard.mjs alert    # one Fleet issue
 */
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { projections, query } from '../db/captain-baselines.mjs';
import { upsertLinearIssueByTitleFingerprint } from '../lib/linear-issue-intake.mjs';
import {
  fail,
  literal,
  loadPredicates,
  read,
  SOURCES,
  substitute,
  template,
} from './golden-path-ratchets-sql.mjs';
import { outreachRows } from './outreach-scoreboard.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
export const SCHEMA = 'jovie.sprint-scoreboard/v1';
export const LATEST = 'docs/metrics/sprint-scoreboard-latest.json';
export const LEDGER = 'docs/metrics/sprint-scoreboard-ledger.ndjson';
export const FINGERPRINT = 'fleet-sprint-scoreboard';
const DAY = 86_400_000;
export const CLICK_DELTA_DAYS = 7;
/** A ledger reading this many days old, or less, still gives a 7d delta. */
export const CLICK_DELTA_MAX_DAYS = 9;
export const VERDICTS = Object.freeze(['pass', 'fail', 'inconclusive']);

const RATCHET = 'scripts/metrics/golden-path-ratchets.mjs --row activation';
const LINKS = 'scripts/metrics/sprint-scoreboard.mjs links query (smart_links)';

/** Rows no producer this job can reach writes yet, with the reason. */
export const UNMEASURED = Object.freeze({
  'web.visitors_7d': {
    source: 'Vercel Web Analytics (project jovie)',
    reason:
      'no read API producer wired into this job; the dashboard figure includes agents and is unfiltered',
  },
  'offers.experiments_live': {
    source: 'Ops experiments.jsonl via the offer gate',
    reason: 'the Ops experiment ledger is not readable from this repository',
  },
  'offers.experiments_passed': {
    source: 'Ops experiments.jsonl via the offer gate',
    reason: 'the Ops experiment ledger is not readable from this repository',
  },
});

const sqlTime = date =>
  literal(
    date
      .toISOString()
      .replace('T', ' ')
      .replace(/\.000Z$/u, '')
  );

/** UTC day-boundary windows ending at the start of today. */
export function windows(now = new Date()) {
  const end = new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
  return {
    end,
    start7: new Date(end.getTime() - 7 * DAY),
    start28: new Date(end.getTime() - 28 * DAY),
  };
}

/** Paid predicates from the business KPI source, never copied. */
export function paidPredicates(root = ROOT) {
  const source = read(SOURCES.signups, root);
  const subscribed = template(
    source,
    /export function freeToPaidConversionSql\([^)]*\): SQL \{\s*return drizzleSql`([^`]*)`;/u,
    'freeToPaidConversionSql'
  );
  const event = template(
    source,
    /export function paidSignupEventSql\([^)]*\): SQL \{\s*return drizzleSql`([^`]*)`;/u,
    'paidSignupEventSql'
  );
  return {
    subscribed: subscriptionId =>
      substitute(subscribed, { subscriptionId }, 'freeToPaidConversionSql'),
    paidEvent: eventType =>
      substitute(event, { eventType }, 'paidSignupEventSql'),
  };
}

const between = (column, start, end) =>
  `${column} >= ${sqlTime(start)} AND ${column} < ${sqlTime(end)}`;

/**
 * Aggregate queries, each one row of counts.
 * @param {{ now?: Date, root?: string, pattern?: string }} [options]
 */
export async function queries({ now, root = ROOT, pattern } = {}) {
  const predicates = await loadPredicates(root, pattern);
  const paid = paidPredicates(root);
  const w = windows(now);
  const customer = predicates.signups(
    'u.deleted_at',
    'u.email',
    'u.account_class'
  );
  const activated = predicates.activated('u.id');
  const in7 = between('u.created_at', w.start7, w.end);
  const in28 = between('u.created_at', w.start28, w.end);
  const users = [
    'SELECT',
    [
      `count(*) FILTER (WHERE ${customer} AND ${in7}) AS signups_7d`,
      `count(*) FILTER (WHERE ${customer} AND ${in28}) AS signups_28d`,
      `count(*) FILTER (WHERE ${customer} AND ${activated} AND ${in7}) AS activated_7d`,
      `count(*) FILTER (WHERE ${customer} AND ${activated} AND ${in28}) AS activated_28d`,
      `count(*) FILTER (WHERE ${customer} AND ${paid.subscribed('u.stripe_subscription_id')}) AS paid_total`,
    ]
      .map(column => `  ${column}`)
      .join(',\n'),
    'FROM users u',
    `WHERE u.created_at < ${sqlTime(w.end)}`,
  ].join('\n');
  const billing = [
    'SELECT',
    `  count(DISTINCT b.user_id) FILTER (WHERE ${customer} AND ${paid.paidEvent('b.event_type')}) AS paid_new_7d`,
    'FROM billing_audit_log b',
    'JOIN users u ON u.id = b.user_id',
    `WHERE ${between('b.created_at', w.start7, w.end)}`,
  ].join('\n');
  const linkCustomer = `u.id IS NOT NULL AND ${customer}`;
  const linkIn7 = between('l.created_at', w.start7, w.end);
  const links = [
    'SELECT',
    [
      `count(*) FILTER (WHERE ${linkCustomer} AND ${linkIn7}) AS created_external_7d`,
      `count(*) FILTER (WHERE l.created_by_user_id IS NULL AND ${linkIn7}) AS created_anonymous_7d`,
      `count(*) FILTER (WHERE l.created_by_user_id IS NOT NULL AND NOT (${linkCustomer}) AND ${linkIn7}) AS created_excluded_7d`,
      'count(*) FILTER (WHERE l.click_count > 0) AS with_click_total',
      'sum(l.click_count) AS clicks_total',
    ]
      .map(column => `  ${column}`)
      .join(',\n'),
    'FROM smart_links l',
    'LEFT JOIN users u ON u.id = l.created_by_user_id',
  ].join('\n');
  const verdict = `key LIKE 'cold:verdict:%' AND value->>'derivedFrom' IS NULL AND ${between('updated_at', w.start7, w.end)}`;
  const sent = `key LIKE 'cold:send:%' AND ${between("(value->>'sentAt')::timestamptz", w.start7, w.end)}`;
  const resolved = `${sent} AND (value->>'resolvedAt')::timestamptz < ${sqlTime(w.end)}`;
  const outreach = `SELECT
    count(*) FILTER (WHERE ${verdict} AND value->>'status' IN ('pass','drop')) AS judged,
    count(*) FILTER (WHERE ${verdict} AND value->>'status' = 'pass' AND value->>'firstDraftPass' = 'true') AS first_pass,
    count(*) FILTER (WHERE ${verdict} AND value->>'status' = 'pass') AS final_pass,
    count(*) FILTER (WHERE ${verdict} AND value->>'status' = 'blocked') AS blocked,
    count(*) FILTER (WHERE ${sent}) AS sends,
    count(*) FILTER (WHERE ${resolved}) AS resolved,
    count(*) FILTER (WHERE ${resolved} AND value->>'positiveReply' = 'true') AS positives,
    sum(power((value->>'yes')::int - CASE WHEN value->>'positiveReply' = 'true' THEN 5 ELSE 0 END, 2)) FILTER (WHERE ${resolved}) AS squared_fifths
    FROM ovie_operating_kv WHERE key LIKE 'cold:send:%' OR key LIKE 'cold:verdict:%'`;
  const all = { users, billing, links, outreach };
  for (const sql of Object.values(all)) projections(sql);
  return { ...all, window: w, internalPattern: predicates.internalPattern };
}

/** A count row must carry exactly the projections, as counts or null. */
export function counts(sql, row) {
  const names = projections(sql);
  if (!row || Object.getPrototypeOf(row) !== Object.prototype)
    fail('Row must be a plain object');
  if (Object.keys(row).sort().join() !== [...names].sort().join())
    fail('Row keys do not match the SQL projections');
  const out = {};
  for (const name of names) {
    const value = row[name] === null ? null : Number(row[name]);
    if (value !== null && (!Number.isSafeInteger(value) || value < 0))
      fail(`Invalid count for ${name}`);
    out[name] = value;
  }
  return out;
}

const known = (value, source, measuredAt) =>
  value === null || value === undefined
    ? unknown(source, measuredAt, 'producer returned no value')
    : { value, source, measuredAt };
const unknown = (source, measuredAt, reason) => ({
  value: null,
  source,
  measuredAt,
  unknown: reason,
});

/**
 * Smart link clicks over the last 7 days: the growth of sum(click_count)
 * since the newest ledger reading 7 to 9 days old. No click events table
 * exists, so this delta is the only honest reading.
 */
export function clickDelta(ledger, clicksTotal, timestamp) {
  const source = `${LEDGER} links.clicks_total delta`;
  if (clicksTotal === null)
    return unknown(source, timestamp, 'clicks_total is unknown');
  const now = Date.parse(timestamp);
  const prior = ledger
    .filter(entry => {
      const age = (now - Date.parse(entry.timestamp)) / DAY;
      return (
        age >= CLICK_DELTA_DAYS &&
        age <= CLICK_DELTA_MAX_DAYS &&
        Number.isSafeInteger(entry.rows?.['links.clicks_total']?.value)
      );
    })
    .at(-1);
  if (!prior)
    return unknown(
      source,
      timestamp,
      `no ledger reading ${CLICK_DELTA_DAYS} to ${CLICK_DELTA_MAX_DAYS} days old yet`
    );
  const delta = clicksTotal - prior.rows['links.clicks_total'].value;
  if (delta < 0)
    return unknown(source, timestamp, 'click total fell (links deleted)');
  return {
    value: delta,
    source,
    measuredAt: timestamp,
    since: prior.timestamp,
  };
}

const RESOLVER_SOURCE =
  'packages/jovie-cli/scripts/release-gate.mjs receipt (@jovie/cli built from main)';

/** Verdict and aggregate scores only; the per-case results are dropped. */
export function resolverRows(receipt, timestamp) {
  const keys = ['verdict', 'accuracy', 'reliability'];
  if (!receipt)
    return Object.fromEntries(
      keys.map(key => [
        `resolver.${key}`,
        unknown(RESOLVER_SOURCE, timestamp, 'no release-gate receipt this run'),
      ])
    );
  const at = receipt.at;
  if (typeof at !== 'string' || new Date(at).toISOString() !== at)
    fail('Release-gate receipt has no valid timestamp');
  if (!VERDICTS.includes(receipt.verdict))
    fail('Release-gate receipt has no verdict');
  const source = `${RESOLVER_SOURCE} gate ${receipt.gate}`;
  const share = value =>
    Number.isFinite(value) && value >= 0 && value <= 1
      ? Number(value.toFixed(6))
      : null;
  return {
    'resolver.verdict': { value: receipt.verdict, source, measuredAt: at },
    'resolver.accuracy': known(share(receipt.metrics?.accuracy), source, at),
    'resolver.reliability': known(
      share(receipt.metrics?.reliability),
      source,
      at
    ),
  };
}

/** Assemble and validate one scoreboard. Pure. */
export function scoreboard({
  timestamp,
  window,
  internalPattern,
  users,
  billing,
  links,
  outreach = undefined,
  ledger = [],
  receipt,
}) {
  const db = name => `${name} via scripts/db/prod-read.mjs`;
  const rows = {
    ...outreachRows(outreach, known, db, timestamp),
    'signups.external_7d': known(users.signups_7d, db(RATCHET), timestamp),
    'signups.external_28d': known(users.signups_28d, db(RATCHET), timestamp),
    'activation.activated_7d': known(
      users.activated_7d,
      db(RATCHET),
      timestamp
    ),
    'activation.activated_28d': known(
      users.activated_28d,
      db(RATCHET),
      timestamp
    ),
    'paid.external_total': known(
      users.paid_total,
      db('signupsSql AND freeToPaidConversionSql over users'),
      timestamp
    ),
    'paid.new_external_7d': known(
      billing.paid_new_7d,
      db('signupsSql AND paidSignupEventSql over billing_audit_log'),
      timestamp
    ),
    'links.created_external_7d': known(
      links.created_external_7d,
      db(LINKS),
      timestamp
    ),
    'links.created_anonymous_7d': known(
      links.created_anonymous_7d,
      db(LINKS),
      timestamp
    ),
    'links.created_excluded_7d': known(
      links.created_excluded_7d,
      db(LINKS),
      timestamp
    ),
    'links.with_click_total': known(
      links.with_click_total,
      db(LINKS),
      timestamp
    ),
    'links.clicks_total': known(links.clicks_total, db(LINKS), timestamp),
    'links.clicks_7d': clickDelta(ledger, links.clicks_total, timestamp),
    ...resolverRows(receipt, timestamp),
    ...Object.fromEntries(
      Object.entries(UNMEASURED).map(([key, { source, reason }]) => [
        key,
        unknown(source, timestamp, reason),
      ])
    ),
  };
  const board = {
    schema: SCHEMA,
    timestamp,
    window: {
      end: window.end.toISOString(),
      start7d: window.start7.toISOString(),
      start28d: window.start28.toISOString(),
    },
    internalAddressPattern: internalPattern,
    rows,
  };
  validate(board);
  return board;
}

const isTime = value =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

/** Contract: every row has a source and timestamp; null means unknown. */
export function validate(board) {
  if (board?.schema !== SCHEMA) fail('Unknown scoreboard schema');
  if (!isTime(board.timestamp)) fail('Scoreboard timestamp is invalid');
  const rows = Object.entries(board.rows ?? {});
  if (!rows.length) fail('Scoreboard has no rows');
  for (const [key, row] of rows) {
    if (!/^[a-z]+\.[a-z][a-z0-9_]{0,47}$/u.test(key))
      fail(`Invalid row key ${key}`);
    const allowed = ['value', 'source', 'measuredAt', 'unknown', 'since'];
    if (Object.keys(row).some(name => !allowed.includes(name)))
      fail(`Row ${key} carries an unexpected field`);
    if (typeof row.source !== 'string' || !row.source.trim())
      fail(`Row ${key} has no source`);
    if (!isTime(row.measuredAt)) fail(`Row ${key} has no timestamp`);
    if (row.since !== undefined && !isTime(row.since))
      fail(`Row ${key} has an invalid since`);
    if (row.value === null) {
      if (typeof row.unknown !== 'string' || !row.unknown.trim())
        fail(`Row ${key} is null without an unknown reason`);
      continue;
    }
    if (row.unknown !== undefined)
      fail(`Row ${key} has a value and an unknown reason`);
    const ok =
      key === 'resolver.verdict'
        ? VERDICTS.includes(row.value)
        : Number.isFinite(row.value) &&
          row.value >= 0 &&
          row.value <= Number.MAX_SAFE_INTEGER;
    if (!ok) fail(`Row ${key} has an invalid value`);
  }
  return board;
}

export function readLedger(root = ROOT) {
  const file = path.join(root, LEDGER);
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map(line => validate(JSON.parse(line)));
}

/**
 * Read, validate everything, then write both files.
 * @param {{ root?: string, out?: string, now?: Date, read?: (sql: string) => Record<string, unknown>, receipt?: Record<string, any>, pattern?: string }} [options]
 */
export async function collect({
  root = ROOT,
  out = root,
  now = new Date(),
  read: readRow = query,
  receipt,
  pattern,
} = {}) {
  const q = await queries({ now, root, pattern });
  const board = scoreboard({
    timestamp: now.toISOString(),
    window: q.window,
    internalPattern: q.internalPattern,
    users: counts(q.users, readRow(q.users)),
    billing: counts(q.billing, readRow(q.billing)),
    links: counts(q.links, readRow(q.links)),
    outreach: counts(q.outreach, readRow(q.outreach)),
    ledger: readLedger(out),
    receipt,
  });
  writeFileSync(path.join(out, LATEST), `${JSON.stringify(board, null, 2)}\n`);
  appendFileSync(path.join(out, LEDGER), `${JSON.stringify(board)}\n`);
  return board;
}

export async function alertFleet(upsert = upsertLinearIssueByTitleFingerprint) {
  const result = await upsert({
    fingerprint: FINGERPRINT,
    title: `[Fleet] Repair the sprint scoreboard [${FINGERPRINT}]`,
    description: `Owner: Fleet. JOV-17766 sprint scoreboard rows are stale or unknown. Inspect the [failed run](https://github.com/jovieinc/jovie/actions/runs/${process.env.GITHUB_RUN_ID}). Never attach database output.\n\n## Definition of done\nA trusted main run passes the scoreboard contract and publishes ${LATEST} through the protected snapshot PR.`,
    priority: 2,
    reopenTerminal: true,
    preserveOpenState: true,
  });
  if (!result?.ok) fail('Fleet intake failed');
}

function option(argv, name) {
  const index = argv.indexOf(name);
  return index === -1 ? undefined : argv[index + 1];
}

async function main(argv) {
  if (argv[0] === 'alert') return alertFleet();
  if (argv[0] === 'sql') {
    const q = await queries();
    process.stdout.write(
      `${[q.users, q.billing, q.links, q.outreach].join(';\n\n')};\n`
    );
    return;
  }
  const receiptPath = option(argv, '--resolver-receipt');
  const receipt =
    receiptPath && existsSync(receiptPath)
      ? JSON.parse(readFileSync(receiptPath, 'utf8'))
      : undefined;
  await collect({ receipt });
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(() => {
    process.stderr.write('Sprint scoreboard failed. Output suppressed.\n');
    process.exitCode = 1;
  });
}
