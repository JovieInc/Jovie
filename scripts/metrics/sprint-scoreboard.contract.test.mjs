import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  alertFleet,
  CLICK_DELTA_MAX_DAYS,
  clickDelta,
  collect,
  counts,
  FINGERPRINT,
  LATEST,
  LEDGER,
  queries,
  readLedger,
  resolverRows,
  SCHEMA,
  scoreboard,
  UNMEASURED,
  validate,
} from './sprint-scoreboard.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const now = new Date('2026-12-22T07:13:00.000Z');
const timestamp = now.toISOString();
const users = {
  signups_7d: 0,
  signups_28d: 0,
  activated_7d: 0,
  activated_28d: 0,
  paid_total: 0,
};
const billing = { paid_new_7d: 0 };
const links = {
  created_external_7d: 0,
  created_anonymous_7d: 3,
  created_excluded_7d: 0,
  with_click_total: 3,
  clicks_total: 10,
};
const receipt = {
  gate: 'cli-smart-link-release@1',
  at: '2026-12-21T18:17:00.000Z',
  verdict: 'fail',
  metrics: { accuracy: 8 / 11, reliability: 9 / 11 },
  results: [{ id: 'case-1', input: 'fixture' }],
};
const build = async (extra = {}) => {
  const q = await queries({ now });
  return scoreboard({
    timestamp,
    window: q.window,
    internalPattern: q.internalPattern,
    users,
    billing,
    links,
    receipt,
    ...extra,
  });
};

test('the published scoreboard, when present, is the last valid ledger entry', () => {
  const latest = path.join(ROOT, LATEST);
  if (!existsSync(latest)) return;
  const ledger = readLedger(ROOT);
  assert.ok(ledger.length);
  assert.deepEqual(
    validate(JSON.parse(readFileSync(latest, 'utf8'))),
    ledger.at(-1)
  );
});

test('queries are count-only and use the unchanged app predicates', async () => {
  const q = await queries({ now });
  const activated =
    'EXISTS ( SELECT 1 FROM creator_profiles cp WHERE cp.user_id = u.id AND cp.onboarding_completed_at IS NOT NULL )';
  assert.ok(q.users.includes(activated));
  assert.ok(q.users.includes('u.stripe_subscription_id IS NOT NULL'));
  assert.ok(q.billing.includes("b.event_type = 'subscription_created'"));
  for (const sql of [q.users, q.billing, q.links]) {
    assert.ok(sql.includes('u.account_class is null'));
    assert.ok(sql.includes('u.deleted_at IS NULL'));
  }
  assert.ok(q.users.includes("u.created_at >= '2026-12-15 00:00:00'"));
  assert.ok(q.users.includes("u.created_at >= '2026-11-24 00:00:00'"));
  assert.ok(q.users.includes("u.created_at < '2026-12-22 00:00:00'"));
  assert.ok(q.links.includes('l.created_by_user_id IS NULL'));
});

test('every row carries a source and a timestamp, and null means unknown', async () => {
  const board = await build();
  assert.equal(board.schema, SCHEMA);
  for (const [key, row] of Object.entries(board.rows)) {
    assert.ok(row.source, key);
    assert.equal(new Date(row.measuredAt).toISOString(), row.measuredAt);
    if (row.value === null) assert.ok(row.unknown, key);
  }
  assert.equal(board.rows['signups.external_28d'].value, 0);
  assert.equal(board.rows['links.created_anonymous_7d'].value, 3);
  assert.equal(board.rows['resolver.verdict'].value, 'fail');
  assert.equal(board.rows['resolver.accuracy'].value, 0.727273);
  assert.equal(board.rows['resolver.accuracy'].measuredAt, receipt.at);
  for (const key of Object.keys(UNMEASURED)) {
    assert.equal(board.rows[key].value, null);
    assert.ok(board.rows[key].unknown);
  }
  assert.equal(board.rows['links.clicks_7d'].value, null);
  assert.ok(!JSON.stringify(board).includes('case-1'));
});

test('the contract fails on a missing source, timestamp, reason or a non-count', async () => {
  const board = await build();
  const broken = mutate => {
    const copy = structuredClone(board);
    mutate(copy.rows);
    return () => validate(copy);
  };
  assert.throws(broken(rows => delete rows['signups.external_7d'].source));
  assert.throws(broken(rows => delete rows['signups.external_7d'].measuredAt));
  assert.throws(
    broken(rows => (rows['signups.external_7d'].measuredAt = 'today'))
  );
  assert.throws(broken(rows => delete rows['web.visitors_7d'].unknown));
  assert.throws(broken(rows => (rows['signups.external_7d'].value = '3')));
  assert.throws(broken(rows => (rows['signups.external_7d'].value = -1)));
  assert.throws(broken(rows => (rows['resolver.verdict'].value = 'maybe')));
  assert.throws(
    broken(
      rows => (rows['signups.external_7d'].email = 'fixture@example.invalid')
    )
  );
  assert.throws(broken(rows => (rows['links.clicks_7d'].unknown = undefined)));
  assert.throws(() => validate({ ...board, rows: {} }));
});

test('count rows keep null as unknown and reject identifiers or extra keys', async () => {
  const q = await queries({ now });
  assert.deepEqual(counts(q.links, { ...links, clicks_total: null }), {
    ...links,
    clicks_total: null,
  });
  const board = await build({ links: { ...links, clicks_total: null } });
  assert.equal(board.rows['links.clicks_total'].value, null);
  assert.ok(board.rows['links.clicks_total'].unknown);
  for (const row of [
    { ...links, id: 1 },
    { ...links, clicks_total: 'many' },
    { ...links, clicks_total: 1.5 },
    { ...links, clicks_total: -1 },
    [links],
    null,
  ])
    assert.throws(() => counts(q.links, row));
});

test('7d clicks are the growth since a ledger reading 7 to 9 days old', () => {
  const entry = (days, value) => ({
    timestamp: new Date(now.getTime() - days * 86_400_000).toISOString(),
    rows: { 'links.clicks_total': { value } },
  });
  assert.equal(clickDelta([], 10, timestamp).value, null);
  assert.equal(clickDelta([entry(1, 9)], 10, timestamp).value, null);
  assert.equal(
    clickDelta([entry(CLICK_DELTA_MAX_DAYS + 1, 1)], 10, timestamp).value,
    null
  );
  const delta = clickDelta(
    [entry(8, 2), entry(7, 4), entry(2, 9)],
    10,
    timestamp
  );
  assert.equal(delta.value, 6);
  assert.equal(delta.since, entry(7, 4).timestamp);
  assert.equal(clickDelta([entry(7, 12)], 10, timestamp).value, null);
  assert.equal(clickDelta([entry(7, 4)], null, timestamp).value, null);
});

test('a missing receipt is unknown and a malformed one fails', () => {
  for (const row of Object.values(resolverRows(undefined, timestamp))) {
    assert.equal(row.value, null);
    assert.ok(row.unknown);
  }
  assert.throws(() =>
    resolverRows({ ...receipt, verdict: 'great' }, timestamp)
  );
  assert.throws(() => resolverRows({ ...receipt, at: 'yesterday' }, timestamp));
  assert.equal(
    resolverRows({ ...receipt, metrics: {} }, timestamp)['resolver.accuracy']
      .value,
    null
  );
});

test('collect validates every query before either write; later runs append', async t => {
  const out = mkdtempSync(path.join(tmpdir(), 'sprint-scoreboard-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  mkdirSync(path.join(out, 'docs/metrics'), { recursive: true });
  const rows = sql =>
    sql.includes('FROM users u') && !sql.includes('billing')
      ? users
      : sql.includes('billing_audit_log')
        ? billing
        : sql.includes('ovie_operating_kv')
          ? {
              judged: 4,
              first_pass: 1,
              final_pass: 3,
              blocked: 1,
              sends: 3,
              resolved: 2,
              positives: 1,
              squared_fifths: 17,
            }
          : links;
  await assert.rejects(
    collect({
      out,
      now,
      read: sql => (sql.includes('smart_links') ? { email: 'x' } : rows(sql)),
    })
  );
  assert.equal(existsSync(path.join(out, LATEST)), false);
  assert.equal(existsSync(path.join(out, LEDGER)), false);
  await collect({ out, now, read: rows, receipt });
  const later = new Date(now.getTime() + 7 * 86_400_000);
  const second = await collect({
    out,
    now: later,
    read: sql =>
      sql.includes('smart_links') ? { ...links, clicks_total: 14 } : rows(sql),
  });
  assert.equal(second.rows['links.clicks_7d'].value, 4);
  assert.equal(second.rows['outreach.first_draft_pass_rate'].value, 0.25);
  assert.equal(second.rows['outreach.simulated_yes_pass_rate'].value, 0.75);
  assert.equal(second.rows['outreach.positive_reply_rate'].value, 0.5);
  assert.equal(second.rows['outreach.simulated_yes_brier'].value, 0.34);
  const ledger = readLedger(out);
  assert.equal(ledger.length, 2);
  assert.deepEqual(
    ledger[1],
    JSON.parse(readFileSync(path.join(out, LATEST), 'utf8'))
  );
});

test('failures use one reopenable Fleet fingerprint and surface intake failures', async () => {
  const requests = [];
  for (let n = 0; n < 2; n++)
    await alertFleet(async request => {
      requests.push(request);
      return { ok: true };
    });
  assert.equal(requests[0].fingerprint, FINGERPRINT);
  assert.equal(requests[0].fingerprint, requests[1].fingerprint);
  assert.ok(requests[0].title.includes(FINGERPRINT));
  assert.equal(requests[0].reopenTerminal, true);
  await assert.rejects(alertFleet(async () => ({ ok: false })));
});
