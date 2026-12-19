import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  baseVersion,
  goldenPathSteps,
  guardRoutes,
  loadRoutes,
  parseTransaction,
  validateRoutes,
} from './golden-path-routes.mts';
import {
  attribute,
  BASELINE_FILE,
  evaluate,
  measure,
  nextCursor,
  resolveFallbacks,
  validate,
} from './golden-path-sentry.mts';

const baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf8'));
const map = loadRoutes();
const clone = () => structuredClone(baseline);

test('route map covers exactly the ten GOLDEN_PATH_STEPS in order', () => {
  assert.equal(goldenPathSteps().length, 10);
  assert.deepEqual(Object.keys(map.steps), goldenPathSteps());
  const reordered = structuredClone(map);
  const [first, ...rest] = Object.entries(reordered.steps);
  reordered.steps = Object.fromEntries([...rest, first]);
  assert.throws(() => validateRoutes(reordered));
  const bad = structuredClone(map);
  bad.steps.start.apis = ['FETCH /api/x'];
  assert.throws(() => validateRoutes(bad));
});

test('attributes issues by culprit to every mapped step and counts the total once', () => {
  const reading = attribute(
    [
      { shortId: 'A', culprit: 'POST /api/chat' },
      { shortId: 'B', culprit: 'GET /[username]' },
      { shortId: 'C', culprit: 'GET /api/cron/frequent' },
      { shortId: 'D', culprit: null },
      { shortId: 'E', culprit: '/start' },
    ],
    map
  );
  assert.deepEqual(reading.steps['qualify-chat'].issues, ['A', 'E']);
  assert.deepEqual(reading.steps['first-use'].issues, ['A']);
  assert.deepEqual(reading.steps.outreach.issues, ['B']);
  assert.equal(reading.steps.upgrade.open, 0);
  assert.equal(reading.total, 3);
});

test('normalizes culprits and URLs to route patterns without counting static segments as profiles', () => {
  assert.deepEqual(parseTransaction('GET /tim/'), {
    method: 'GET',
    path: '/tim',
  });
  assert.deepEqual(parseTransaction('https://jov.ie/(home)/tim?ref=x#y'), {
    method: null,
    path: '/tim',
  });
  assert.equal(parseTransaction(''), null);
  assert.equal(parseTransaction('middleware GET'), null);
  const reading = attribute(
    [
      { shortId: 'TIM', culprit: 'GET /tim' },
      { shortId: 'LINK', culprit: 'GET /l/qfyqjacf' },
      { shortId: 'APP', culprit: 'GET /app' },
      { shortId: 'SIGNUP', culprit: 'GET /signup' },
      {
        shortId: '11V',
        culprit: 'middleware GET',
        fallback: {
          source: 'url',
          values: ['https://jovie-fbinhkexa-jovie.vercel.app/dualipa'],
        },
      },
      {
        shortId: '11M',
        culprit: '',
        fallback: { source: 'trace', values: ['POST /api/stripe/webhooks'] },
      },
      { shortId: 'BARE', culprit: '' },
    ],
    map
  );
  assert.deepEqual(reading.steps.outreach.issues, ['11V', 'TIM']);
  assert.deepEqual(reading.steps['claim-landing'].issues, ['11V', 'TIM']);
  assert.ok(reading.steps['hosted-test-checkout'].issues.includes('11M'));
  const counted = new Set(
    Object.values(reading.steps).flatMap(row => row.issues)
  );
  for (const id of ['LINK', 'APP', 'BARE']) assert.ok(!counted.has(id), id);
});

test('looks up events only for culprits that are not routes, serially and bounded', async () => {
  let active = 0;
  const looked = [];
  const resolved = await resolveFallbacks(
    [
      { id: '1', shortId: 'ROUTE', culprit: 'POST /api/chat' },
      { id: '2', shortId: 'MW', culprit: 'middleware GET' },
      { id: '3', shortId: 'EMPTY', culprit: '' },
    ],
    async id => {
      active += 1;
      assert.equal(active, 1);
      looked.push(id);
      await new Promise(resolve => setImmediate(resolve));
      active -= 1;
      return id === '2' ? { source: 'url', values: ['/tim'] } : undefined;
    }
  );
  assert.deepEqual(looked, ['2', '3']);
  assert.deepEqual(resolved[1].fallback, { source: 'url', values: ['/tim'] });
  assert.ok(!('id' in resolved[0]));
  const many = Array.from({ length: 21 }, (_, i) => ({
    id: String(i),
    shortId: String(i),
    culprit: '',
  }));
  await assert.rejects(resolveFallbacks(many, async () => undefined));
});

test('accepts the committed baseline as a reading', () => {
  assert.ok(evaluate(clone(), baseline).every(row => row.status === 'pass'));
});

test('rejects a regression fixture and names the new issue', () => {
  const reading = clone();
  reading.steps.upgrade = { open: 1, issues: ['JOVIE-WEB-NEW'] };
  reading.total += 1;
  const failing = evaluate(reading, baseline).filter(
    row => row.status !== 'pass'
  );
  assert.deepEqual(
    failing.map(row => row.key),
    ['upgrade', 'total']
  );
  assert.deepEqual(failing[0].newIssues, ['JOVIE-WEB-NEW']);
});

test('a replacement issue fails even when the count does not rise', () => {
  const step = Object.keys(baseline.steps).find(
    key => baseline.steps[key].open > 0
  );
  const reading = clone();
  const [gone, ...kept] = reading.steps[step].issues;
  reading.steps[step].issues = [...kept, 'JOVIE-WEB-NEW3'].sort();
  for (const row of Object.values(reading.steps)) {
    row.issues = row.issues.map(id => (id === gone ? 'JOVIE-WEB-NEW3' : id));
    row.issues = [...new Set(row.issues)].sort();
    row.open = row.issues.length;
  }
  reading.total = new Set(
    Object.values(reading.steps).flatMap(r => r.issues)
  ).size;
  const rows = evaluate(reading, baseline);
  const row = rows.find(r => r.key === step);
  assert.equal(row.open, row.baseline);
  assert.equal(row.status, 'regression');
  assert.deepEqual(row.newIssues, ['JOVIE-WEB-NEW3']);
  assert.equal(rows.find(r => r.key === 'total').status, 'regression');
});

test('a reading taken with a different setup fails the check and cannot rebaseline', () => {
  for (const change of [
    { environments: ['vercel-production'] },
    { query: 'is:unresolved level:error' },
    { statsPeriod: '14d' },
    { project: 'other' },
  ]) {
    const reading = clone();
    reading.setup = { ...reading.setup, ...change };
    const rows = evaluate(reading, baseline);
    assert.ok(
      rows.some(r => r.key === 'setup' && r.status === 'setup-mismatch'),
      JSON.stringify(change)
    );
    assert.throws(() => validate(reading, baseline));
  }
});

test('guard needs an explicit base and the route map can only gain routes', () => {
  assert.throws(() => baseVersion(BASELINE_FILE, undefined), /--base/);
  const calls = [];
  const git = (...args) => {
    calls.push(args[0]);
    if (args[0] === 'rev-parse') return 'abc';
    if (args[0] === 'ls-tree') return '';
    throw new Error('unexpected');
  };
  assert.equal(baseVersion(BASELINE_FILE, 'origin/main', git), undefined);
  assert.deepEqual(calls, ['rev-parse', 'ls-tree']);
  assert.throws(() =>
    baseVersion(BASELINE_FILE, 'nope', () => {
      throw new Error('bad ref');
    })
  );
  guardRoutes(map, map);
  const gained = structuredClone(map);
  gained.steps.upgrade.apis.push('GET /api/billing/health');
  guardRoutes(gained, map);
  const removed = structuredClone(map);
  removed.steps.outreach.apis = [];
  assert.throws(() => guardRoutes(removed, map), /removed outreach apis/);
  const moved = structuredClone(map);
  moved.steps.outreach.lab = { path: '/somewhere' };
  assert.throws(() => guardRoutes(moved, map), /lab path/);
});

test('treats a missing step reading as incomplete, never as zero', () => {
  const reading = clone();
  delete reading.steps.start;
  assert.equal(
    evaluate(reading, baseline).find(row => row.key === 'start')?.status,
    'incomplete'
  );
});

test('baseline counts can only go down', () => {
  const lower = clone();
  lower.steps['hosted-test-checkout'] = { open: 0, issues: [] };
  lower.total = new Set(
    Object.values(lower.steps).flatMap(row => row.issues)
  ).size;
  validate(lower, baseline);
  const raised = clone();
  raised.steps.upgrade = { open: 1, issues: ['X'] };
  assert.throws(() => validate(raised, baseline));
  const dropped = clone();
  delete dropped.steps.upgrade;
  assert.throws(() => validate(dropped, baseline));
  assert.throws(() => validate({ ...clone(), total: 1.5 }, baseline));
});

test('pages through Sentry cursors and refuses an unbounded scan', async () => {
  const link =
    '<https://sentry.io/x?cursor=0:0:1>; rel="previous"; results="false"; cursor="0:0:1", <https://sentry.io/x?cursor=0:100:0>; rel="next"; results="true"; cursor="0:100:0"';
  assert.equal(nextCursor(link), '0:100:0');
  assert.equal(
    nextCursor(link.replace('results="true"', 'results="false"')),
    null
  );
  const seen = [];
  const issues = await measure(async cursor => {
    seen.push(cursor);
    return {
      issues: [{ shortId: String(seen.length), culprit: null }],
      next: seen.length < 2 ? 'c2' : null,
    };
  });
  assert.deepEqual(seen, [null, 'c2']);
  assert.equal(issues.length, 2);
  await assert.rejects(measure(async () => ({ issues: [], next: 'again' })));
});
