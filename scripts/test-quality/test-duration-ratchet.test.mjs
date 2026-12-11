import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkDurations,
  checkPolicyTightened,
  durationKey,
} from './test-duration-ratchet.mjs';
import { collectVitestDurations } from './vitest-duration-reporter.mjs';

const row = (kind, file, durationMs, title = '') => ({
  kind,
  file,
  title,
  durationMs,
});
const legacy = row('case', 'old.test.mjs', 2400, 'existing debt');
const policy = {
  caseMs: 2000,
  fileMs: 5000,
  exceptions: { [durationKey(legacy)]: 2500 },
};

test('reports new or regressed case and file debt independently', () => {
  const newSlow = row('case', 'new.test.mjs', 2001, 'new slow case');
  const newFile = row('file', 'new.test.mjs', 5001);
  const regressed = { ...legacy, durationMs: 2501 };
  assert.deepEqual(
    checkDurations(policy, [newSlow, newFile, regressed]).map(r => r.limitMs),
    [2000, 5000, 2500]
  );
  assert.deepEqual(checkDurations(policy, [legacy]), []);
});

test('a removed exception cannot be traded for new debt', () => {
  assert.throws(
    () =>
      checkPolicyTightened(policy, {
        ...policy,
        exceptions: {
          [durationKey(row('case', 'other.test.mjs', 2400, 'other'))]: 2400,
        },
      }),
    /new or increased exception/
  );
  assert.throws(
    () => checkPolicyTightened(policy, { ...policy, caseMs: 2100 }),
    /budget increased/
  );
  assert.throws(
    () =>
      checkPolicyTightened(policy, {
        ...policy,
        exceptions: { [durationKey(legacy)]: 2501 },
      }),
    /new or increased exception/
  );
  assert.doesNotThrow(() =>
    checkPolicyTightened(policy, { ...policy, exceptions: {} })
  );
});

test('rejects empty, ambiguous and invalid evidence rather than passing', () => {
  assert.throws(() => checkDurations(policy, []), /no timing rows/);
  assert.throws(
    () => checkDurations(policy, [legacy, legacy]),
    /duplicate timing key/
  );
  assert.throws(
    () => checkDurations(policy, [{ ...legacy, durationMs: null }]),
    /invalid duration/
  );
  assert.throws(
    () => checkDurations(policy, [{ ...legacy, file: '../elsewhere' }]),
    /invalid timing identity/
  );
});

test('Vitest evidence records clean timings separately from retries and skips', () => {
  const makeCase = (name, state, retryCount = 0) => ({
    fullName: name,
    options: {},
    result: () => ({ state }),
    diagnostic: () => ({ duration: 30, retryCount, repeatCount: 0 }),
  });
  const oneFile = (file, cases) => ({
    moduleId: `/workspace/${file}`,
    project: { name: 'scripts' },
    state: () => 'passed',
    children: { allTests: () => cases },
    diagnostic: () => ({ duration: 350 }),
  });
  const report = collectVitestDurations({
    modules: [
      oneFile('example.test.mjs', [
        makeCase('same title', 'passed'),
        makeCase('same title', 'passed'),
        makeCase('skipped', 'skipped'),
      ]),
      oneFile('retry.test.mjs', [makeCase('retried', 'passed', 1)]),
    ],
    root: '/workspace',
    complete: true,
    profile: 'scripts-v5',
  });
  assert.deepEqual(report.excluded, { skipped: 1, nonClean: 1 });
  assert.deepEqual(
    report.rows.map(({ kind, file, durationMs, occurrence }) => [
      kind,
      file,
      durationMs,
      occurrence,
    ]),
    [
      ['case', 'example.test.mjs', 30, 0],
      ['case', 'example.test.mjs', 30, 1],
      ['file', 'example.test.mjs', 350, undefined],
    ]
  );
});
