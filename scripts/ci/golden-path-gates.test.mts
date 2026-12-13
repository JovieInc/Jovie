import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluate, measure, validate } from './golden-path-gates.mts';

const floors = {
  'golden-path': 0,
  'synthetic-monitoring': 5,
  'm2-revenue-path-canary': 16,
  'golden-path-nightly': 20,
  stagingHealth: 16,
  stagingWalk: 1,
};

async function observe(limit = 100) {
  const queried: number[] = [];
  const samples = await measure({
    runs(name, size) {
      const staging = name === 'staging-controller';
      const green = staging ? 0 : floors[name as keyof typeof floors];
      return Array.from({ length: Math.min(limit, size) }, (_, id) => ({
        id,
        conclusion: id < green ? 'success' : 'failure',
      }));
    },
    jobs(id) {
      queried.push(id);
      if (id === 0) return [];
      return [
        {
          name: 'staging-release / Canary Health Gate (staging) / Canary health gate',
          conclusion: 'success',
        },
        {
          name: 'staging-release / Golden Path staging gate',
          conclusion: id === 1 ? 'skipped' : id === 17 ? 'success' : 'failure',
        },
      ];
    },
  });
  return { queried, samples };
}

test('counts actual jobs independently of the failed parent and stops when both windows fill', async () => {
  const { samples, queried } = await observe();
  assert.equal(queried.length, 18);
  assert.deepEqual(
    evaluate(samples, floors).map(row => row.green),
    [0, 5, 16, 20, 16, 1]
  );
  assert.ok(evaluate(samples, floors).every(row => row.status === 'pass'));
});

test('fails incomplete windows even when the floor is zero', async () => {
  assert.ok(
    evaluate((await observe(10)).samples, floors).every(
      row => row.status === 'incomplete'
    )
  );
});

test('flags only regressed metrics and never counts a cancellation as green', async () => {
  const { samples } = await observe();
  samples.stagingWalk[15] = 'failure';
  samples['golden-path-nightly'][0] = 'cancelled';
  assert.deepEqual(
    evaluate(samples, floors)
      .filter(row => row.status === 'regression')
      .map(row => row.key),
    ['golden-path-nightly', 'stagingWalk']
  );
});

test('floors can tighten but cannot disappear, loosen or exceed their window', () => {
  validate({ ...floors, stagingWalk: 2 }, floors);
  for (const stagingWalk of [0, 1.5, 17, Number.NaN]) {
    assert.throws(() => validate({ ...floors, stagingWalk }, floors));
  }
  assert.throws(() => validate(JSON.parse('{}'), floors));
});
