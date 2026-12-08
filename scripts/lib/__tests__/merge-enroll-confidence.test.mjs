import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateMergeEnrollConfidence } from '../merge-enroll-confidence.mjs';

const main = 'c'.repeat(40);
const stale = 'b'.repeat(40);

test('fresh main and no parity runs admits enqueue', () => {
  assert.deepEqual(
    evaluateMergeEnrollConfidence({ baseRefOid: main, currentMainSha: main }),
    { ok: true, reason: 'fresh' }
  );
});

test('main drift blocks enqueue', () => {
  const result = evaluateMergeEnrollConfidence({
    baseRefOid: stale,
    currentMainSha: main,
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /^main-drift:/);
});

test('in-flight Storybook parity twin blocks enqueue', () => {
  const result = evaluateMergeEnrollConfidence({
    baseRefOid: main,
    currentMainSha: main,
    checkRuns: [
      {
        name: 'Storybook Surface Matrix (PR parity)',
        status: 'in_progress',
        conclusion: null,
        completedAt: null,
      },
    ],
  });
  assert.equal(result.ok, false);
  assert.equal(
    result.reason,
    'mq-parity-pending:Storybook Surface Matrix (PR parity)'
  );
});

test('failed Storybook parity twin blocks enqueue', () => {
  const result = evaluateMergeEnrollConfidence({
    baseRefOid: main,
    currentMainSha: main,
    checkRuns: [
      {
        name: 'Storybook Surface Matrix (PR parity)',
        status: 'completed',
        conclusion: 'failure',
        completedAt: '2026-12-08T12:00:00Z',
      },
    ],
  });
  assert.equal(result.ok, false);
  assert.equal(
    result.reason,
    'mq-parity-failed:Storybook Surface Matrix (PR parity)'
  );
});

test('successful Storybook parity twin admits enqueue', () => {
  assert.deepEqual(
    evaluateMergeEnrollConfidence({
      baseRefOid: main,
      currentMainSha: main,
      checkRuns: [
        {
          name: 'Storybook Surface Matrix (PR parity)',
          status: 'completed',
          conclusion: 'success',
          completedAt: '2026-12-08T12:00:00Z',
        },
      ],
    }),
    { ok: true, reason: 'fresh' }
  );
});
