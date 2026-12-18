import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  alertFleet,
  collect,
  projections,
  snapshot,
} from './captain-baselines.mjs';

const sql = 'SELECT count(*) AS total_count FROM sample';
const sample = { captain: 'links', sql, row: { total_count: 2 } };
const timestamp = '2026-12-17T00:00:00.000Z';

// @queue-drift-baseline {"baseline":"docs/metrics/captain-baselines-latest.json","semantic":"combine-safe"}
test('the published snapshot matches the last ledger entry regardless of count changes', () => {
  const metrics = join(import.meta.dirname, '../../docs/metrics');
  const latest = JSON.parse(
    readFileSync(join(metrics, 'captain-baselines-latest.json'), 'utf8')
  );
  const ledger = readFileSync(
    join(metrics, 'captain-baselines-ledger.ndjson'),
    'utf8'
  );
  assert.deepEqual(latest, JSON.parse(ledger.trimEnd().split('\n').at(-1)));
  const { timestamp: recorded, ...values } = latest;
  assert.equal(new Date(recorded).toISOString(), recorded);
  assert.ok(Object.keys(values).length);
  for (const [key, value] of Object.entries(values)) {
    assert.match(
      key,
      /^(links|profiles|library|presence)\.[a-z][a-z0-9_]{0,47}$/
    );
    assert.ok(value === null || Number.isFinite(value));
  }
});

test('only the timestamp and namespaced numeric aggregates survive', () => {
  assert.deepEqual(
    snapshot(
      [
        sample,
        {
          captain: 'library',
          sql: `SELECT sum(n) AS total, AVG(n) FILTER (WHERE n > 0) AS mean,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY n) AS median FROM sample`,
          row: { total: 0, mean: 1.25, median: null },
        },
      ],
      timestamp
    ),
    {
      timestamp,
      'links.total_count': 2,
      'library.total': 0,
      'library.mean': 1.25,
      'library.median': null,
    }
  );
});

test('rejects rows, identifiers, strings, unsafe numbers and duplicate keys', () => {
  for (const row of [
    [{ total_count: 1 }],
    { id: 123, email: 'fixture@example.invalid' },
    { total_count: 1, handle: 'fixture' },
    { id: 1 },
    null,
    {},
    ...['3', false, {}, [], NaN, Infinity, 2 ** 53].map(total_count => ({
      total_count,
    })),
  ])
    assert.throws(() => snapshot([{ ...sample, row }]));
  assert.throws(() => snapshot([sample, sample]));
  assert.throws(() => snapshot([sample], 'yesterday'));
  assert.throws(() => snapshot([]));
});

test('rejects non-aggregate, unexpected and ambiguous projections', () => {
  for (const query of [
    'SELECT id AS total_count FROM sample',
    'SELECT count(*) AS user_id FROM sample',
    'SELECT count(*) AS n, email FROM sample',
    'SELECT count(*) AS n, avg(x) AS n FROM sample',
    'SELECT count(*) AS n FROM sample UNION SELECT id FROM sample',
    'SELECT count(*) AS n; DELETE FROM sample',
    'SELECT count(*) AS n FROM sample -- comment',
  ])
    assert.throws(() => projections(query));
});

test('all captains validate before either write; later runs append one complete line', t => {
  const root = mkdtempSync(join(tmpdir(), 'captain-baselines-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'scripts/db/captain-baselines');
  const metrics = join(root, 'docs/metrics');
  mkdirSync(dir, { recursive: true });
  mkdirSync(metrics, { recursive: true });
  const latest = join(metrics, 'captain-baselines-latest.json');
  const ledger = join(metrics, 'captain-baselines-ledger.ndjson');
  collect(root, assert.fail);
  assert.equal(existsSync(latest), false);
  writeFileSync(join(dir, 'links.sql'), `${sql};`);
  writeFileSync(join(dir, 'presence.sql'), sql.replace('sample', 'other'));
  assert.throws(() =>
    collect(root, q => (q === sql ? sample.row : { email: 'fixture' }))
  );
  assert.equal(existsSync(latest), false);
  assert.equal(existsSync(ledger), false);
  for (const total_count of [1, 2]) collect(root, () => ({ total_count }));
  const entries = readFileSync(ledger, 'utf8')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line));
  assert.deepEqual(
    entries.map(item => item['links.total_count']),
    [1, 2]
  );
  assert.deepEqual(entries[1], JSON.parse(readFileSync(latest, 'utf8')));
});

test('failures use one reopenable Fleet fingerprint and surface intake failures', async () => {
  const requests = [];
  for (let n = 0; n < 2; n++)
    await alertFleet(async request => {
      requests.push(request);
      return { ok: true };
    });
  assert.equal(requests[0].fingerprint, requests[1].fingerprint);
  assert.ok(requests[0].title.includes(requests[0].fingerprint));
  assert.equal(requests[0].reopenTerminal, true);
  await assert.rejects(alertFleet(async () => ({ ok: false })));
});
