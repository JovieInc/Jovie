import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  goldenPathSteps,
  loadRoutes,
  validateRoutes,
} from './golden-path-routes.mts';
import {
  attribute,
  BASELINE_FILE,
  evaluate,
  measure,
  nextCursor,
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
  lower.total -= 1;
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
