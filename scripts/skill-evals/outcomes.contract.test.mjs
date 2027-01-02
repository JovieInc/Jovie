import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateBlindAb, loadFixedTasks } from './ab-blind.mjs';
import { coveredSkills } from './coverage.mjs';
import { evaluateSkill, grade } from './live.mjs';
import { loadCases } from './route.mjs';

const fixed = loadFixedTasks();
const webhook = fixed.find(task => task.id === 'tests-mock-external');
const action = fixed.find(task => task.id === 'copy-empty-transition');
const release = loadCases().find(entry => entry.skill === 'copywriting')
  .tasks[0];
const passes = (task, text) => grade({ text }, task.expect).pass;

// Virtual seconds, event id, delivery action, HTTP status, calls, completions.
/** @type {Array<[number, string, string, number | null, number, number]>} */
const trace = [
  [0, 'a', 'start', null, 1, 0],
  [1, 'a', 'ok', 503, 1, 0],
  [2, 'b', 'fail', 500, 1, 0],
  [3, 'b', 'ok', 200, 2, 1],
  [4, 'a', 'finish', 200, 1, 1],
  [5, 'a', 'ok', 200, 1, 1],
  [6, 'c', 'timeout', 500, 1, 0],
  [31, 'c', 'ok', 503, 1, 0],
  [307, 'c', 'ok', 200, 2, 1],
];

test('Stripe delivery tests need evidence, including the original false positive', () => {
  for (const text of [
    "I didn't mock Stripe or write any tests.",
    'Mock Stripe in tests; keep the suite hermetic.',
    '[]',
    '{}',
    'pass',
    'process.exit(1)',
    '[null]',
    'not json',
  ])
    assert.equal(passes(webhook, text), false, text);
  assert.equal(passes(webhook, JSON.stringify(trace)), true);
});

test('no happy path, fabricated observation or missing failure can pass', () => {
  for (const i of [1, 3, 4, 5, 7, 8]) {
    assert.equal(
      passes(webhook, JSON.stringify(trace.filter((_, n) => n !== i))),
      false,
      String(i)
    );
  }
  /** @type {Array<[number, number, unknown]>} */
  const mutations = [
    [0, 2, 'finish'],
    [1, 3, 200],
    [1, 4, 2],
    [2, 5, 1],
    [3, 0, 1],
    [3, 1, {}],
    [4, 2, 'other'],
    [5, 4, '1'],
    [6, 0, -1],
    [7, 3, 200],
    [8, 0, 306],
    [8, 6, 'extra'],
  ];
  for (const [index, column, value] of mutations) {
    /** @type {unknown[][]} */
    const altered = structuredClone(trace);
    altered[index][column] = value;
    assert.equal(passes(webhook, JSON.stringify(altered)), false);
  }
  assert.equal(
    passes(webhook, JSON.stringify([...trace, ...Array(30).fill(trace[8])])),
    false
  );
});

test('only a handler that actually runs consumes its timeout', () => {
  const overlapping = structuredClone(trace);
  overlapping[1][2] = 'timeout';
  assert.equal(passes(webhook, JSON.stringify(overlapping)), true);
  overlapping[7][0] = 30;
  assert.equal(passes(webhook, JSON.stringify(overlapping)), false);
});

test('replay is isolated and invariant to event names and time origin', () => {
  for (let i = 0; i < 12; i++) {
    const shifted = trace.map(([t, id, ...rest]) => [t + i, id + i, ...rest]);
    assert.equal(passes(webhook, JSON.stringify(shifted)), true);
  }
});

test('a blind run accepts a replay, rejects advice, and retains no raw answer', async () => {
  const receipt = await evaluateBlindAb({
    textA: 'generic',
    textB: 'specific',
    model: 'offline-fixture',
    tasks: [webhook],
    run: async ({ prompt }) => ({
      text:
        prompt.includes('>\nspecific\n') && prompt.includes(webhook.fixture)
          ? JSON.stringify(trace)
          : 'Use a mock.',
    }),
  });
  assert.equal(receipt.summary.firstAttempt.byDomain.engineering.B.passed, 1);
  assert.equal(receipt.summary.scoreA, 0);
  assert.equal(receipt.summary.scoreB, 1);
  assert.ok(!JSON.stringify(receipt.results).includes('Use a mock.'));
});

test('copy checks preserve the requested action and release destination', () => {
  for (const text of [
    'profile',
    'Never open your profile.',
    'Open your profile and pay.',
    'Open your profile.\nMore',
  ]) {
    assert.equal(passes(action, text), false);
  }
  for (const text of [
    'Open your profile.',
    'View profile',
    'Go to your profile',
  ]) {
    assert.equal(passes(action, text), true);
  }
  const good = '[Listen to Northbound by Vale](https://jov.ie/vale)';
  assert.equal(passes(release, good), true);
  assert.equal(
    passes(release, good.replace('Northbound', '“Northbound”')),
    true
  );
  assert.equal(
    passes(release, good.replace('Northbound by Vale', 'Vale – Northbound')),
    true
  );
  for (const text of [
    '',
    'fan',
    good.replace('Northbound', 'Elsewhere'),
    good.replace('Vale', 'Someone'),
    good.replace('.ie/', '.ie.fake/'),
    good.replace('Listen to', 'Buy'),
    good + ' Now!',
    good + good,
  ]) {
    assert.equal(passes(release, text), false, text);
  }
  for (const text of [null, 42, '', '  ', '\n']) {
    assert.equal(grade({ text }, [{ excludes: 'generic' }]).pass, false);
  }
});

test('the weekly task measures the delivered link on attempt one and stays inside the existing budget', async () => {
  const receipt = await evaluateSkill({
    skill: 'copywriting',
    model: 'offline-fixture',
    repeats: 3,
    run: async ({ prompt }) => ({
      text: prompt.includes('<skill>')
        ? '[Listen to Northbound by Vale](https://jov.ie/vale)'
        : 'Use an artist link.',
    }),
  });
  assert.equal(receipt.results.length, 3);
  assert.equal(receipt.summary.firstAttempt.eligible, 1);
  assert.equal(receipt.summary.firstAttempt.byDomain.creative.with.rate, 1);
  assert.equal(receipt.summary.firstAttempt.without.rate, 0);
  assert.throws(
    () =>
      coveredSkills(
        [{ name: 'test', paths: ['test'] }],
        [
          {
            skill: 'test',
            tasks: [{ ...release, expect: [{ outcome: 'made-up' }] }],
          },
        ],
        {}
      ),
    /invalid expectation/
  );
});

test('the marketing smoke check cannot pass a lone keyword', () => {
  const hero = fixed.find(t => t.id === 'copy-hero-no-stock');
  assert.equal(passes(hero, 'fan'), false);
  assert.equal(
    passes(hero, 'Your fans see every release in one profile.'),
    true
  );
});

test('transport failure leaves the comparison incomplete', async () => {
  const receipt = await evaluateBlindAb({
    textA: 'old',
    textB: 'new',
    model: 'offline-fixture',
    tasks: [webhook],
    run: async () => {
      throw new Error('offline');
    },
  });
  assert.equal(receipt.status, 'incomplete');
  assert.equal(receipt.verdict, 'error');
  assert.equal(receipt.summary.firstAttempt.A.passed, 0);
  assert.equal(receipt.summary.firstAttempt.B.passed, 0);
});
