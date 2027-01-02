import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateBlindAb } from './ab-blind.mjs';
import {
  AbCiBudgetError,
  assertAbCiBudget,
  ciAbBudgetMs,
  ciRelayTimeoutMs,
  parsePositiveMs,
} from './ab-ci-budget.mjs';

test('parsePositiveMs rejects non-positive values', () => {
  assert.equal(parsePositiveMs('120000', 1), 120_000);
  assert.equal(parsePositiveMs('nope', 5), 5);
  assert.equal(parsePositiveMs('0', 9), 9);
});

test('CI relay timeout defaults to 90s under GITHUB_ACTIONS', () => {
  assert.equal(ciRelayTimeoutMs({ GITHUB_ACTIONS: 'true' }), 90_000);
  assert.equal(ciRelayTimeoutMs({}), undefined);
});

test('assertAbCiBudget throws past deadline', () => {
  assert.throws(() => assertAbCiBudget(Date.now() - 1), AbCiBudgetError);
});

test('evaluateBlindAb stops before relay when CI budget is exhausted', async () => {
  const tasks = [
    {
      id: 'a',
      kind: 'normal',
      prompt: 'say hi',
      source: 'test',
      expect: [{ includes: 'hi' }],
    },
    {
      id: 'b',
      kind: 'normal',
      prompt: 'say bye',
      source: 'test',
      expect: [{ includes: 'bye' }],
    },
  ];
  let calls = 0;
  const run = async () => {
    calls += 1;
    return { text: 'hi', costUsd: 0 };
  };
  await assert.rejects(
    () =>
      evaluateBlindAb({
        textA: 'alpha',
        textB: 'beta',
        tasks,
        model: 'mock/test',
        run,
        repeats: 1,
        deadlineAt: Date.now() - 1,
      }),
    AbCiBudgetError
  );
  assert.equal(calls, 0);
});

test('ciAbBudgetMs is set only in GitHub Actions', () => {
  assert.equal(ciAbBudgetMs({ GITHUB_ACTIONS: 'true' }), 7 * 60_000);
  assert.equal(ciAbBudgetMs({}), null);
});
