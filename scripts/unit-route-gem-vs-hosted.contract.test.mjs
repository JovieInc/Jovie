import assert from 'node:assert/strict';
import test from 'node:test';

import { classifyRun, summarize } from './unit-route-gem-vs-hosted.mjs';

const policy = {
  fixedRunnerLabel: 'jovie-runner',
  hostedRunnerLabel: 'ubuntu-24.04',
};
const job = (labels, startSecond, endSecond, name = 'Unit Tests (1/14)') => ({
  name,
  labels,
  conclusion: 'success',
  started_at: new Date(Date.UTC(2026, 11, 19, 0, 0, startSecond)).toISOString(),
  completed_at: new Date(Date.UTC(2026, 11, 19, 0, 0, endSecond)).toISOString(),
});
const run = {
  id: 7,
  run_started_at: '2026-12-19T00:00:00Z',
  updated_at: '2026-12-19T00:10:00Z',
};

test('classifies runs by where every unit shard ran', () => {
  const gem = classifyRun(
    run,
    [
      job(['jovie-runner'], 0, 100),
      job(['jovie-runner'], 0, 80, 'Unit Tests (packages/ui)'),
      job(['ubuntu-latest'], 0, 5, 'Lint'),
    ],
    policy
  );
  assert.deepEqual(gem, {
    id: 7,
    runner: 'gem',
    wallSeconds: 600,
    shardSeconds: [100, 80],
  });
  assert.equal(
    classifyRun(run, [job(['ubuntu-24.04'], 0, 120)], policy).runner,
    'hosted'
  );
  assert.equal(
    classifyRun(
      run,
      [job(['jovie-runner'], 0, 1), job(['ubuntu-24.04'], 0, 1)],
      policy
    ),
    null
  );
  assert.equal(
    classifyRun(run, [job(['ubuntu-latest'], 0, 1, 'Lint')], policy),
    null
  );
});

test('needs 30 merge groups on each side before a verdict', () => {
  const sample = (runner, wall, shard) => ({
    id: 1,
    runner,
    wallSeconds: wall,
    shardSeconds: [shard],
  });
  const few = summarize([sample('gem', 100, 50), sample('hosted', 200, 90)]);
  assert.equal(few.verdict, 'insufficient-sample');
  const many = [
    ...Array.from({ length: 30 }, () => sample('gem', 400, 100)),
    ...Array.from({ length: 30 }, () => sample('hosted', 500, 150)),
  ];
  assert.equal(summarize(many).verdict, 'gem-faster');
  const slower = many.map(item =>
    item.runner === 'gem' ? { ...item, wallSeconds: 900 } : item
  );
  assert.equal(summarize(slower).verdict, 'hosted-faster-or-equal');
});
