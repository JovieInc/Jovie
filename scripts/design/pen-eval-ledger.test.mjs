import assert from 'node:assert/strict';
import { test } from 'node:test';
import { productionEvalRows } from './pen-eval-ledger.mjs';

const sha = 'a'.repeat(40);
const frame = {
  sectionId: 'homepage/hero',
  penNodeId: 'hero',
  mode: 'dark',
  viewport: '390x844',
};
const receipt = {
  schema: 'pen-still-diff/v1',
  frames: [
    {
      ...frame,
      verdict: 'fail',
      judgment: {
        ssim: 0.78,
        sectionHeightRatio: 1.25,
        mockupAspectError: null,
        mockupAreaError: 0.3,
        textBlockYDelta: 0,
      },
    },
    { ...frame, mode: 'light', verdict: 'pass' },
    { ...frame, verdict: 'waiting', reason: 'capture-auth-missing' },
  ],
  sample: { verdict: 'pass' },
};

test('records real frame verdicts, preserving zero and unavailable measurements', () => {
  const rows = productionEvalRows(receipt, { servedSha: sha }, sha);
  assert.deepEqual(
    rows.map(row => row.verdict),
    ['fail', 'pass', 'waiting']
  );
  assert.deepEqual(rows[0], {
    schema: 'jovie.pen-eval/v1',
    servedSha: sha,
    surface: 'homepage',
    ...frame,
    verdict: 'fail',
    reason: null,
    ssim: 0.78,
    boxErrors: {
      sectionHeight: 0.25,
      mockupAspect: null,
      mockupArea: 0.3,
      textBlockY: 0,
    },
  });
  assert.equal(rows[2].reason, 'capture-auth-missing');
  assert.equal(rows[2].ssim, null);
  assert.equal(rows[2].boxErrors, null);
});

test('rejects superseded, mismatched or unverified build identities', () => {
  assert.deepEqual(
    productionEvalRows(receipt, { servedSha: sha, superseded: {} }, sha),
    []
  );
  assert.deepEqual(
    productionEvalRows(receipt, { servedSha: sha }, 'b'.repeat(40)),
    []
  );
  assert.deepEqual(productionEvalRows(receipt, {}, sha), []);
});

test('fails visibly on an unknown comparator receipt version', () => {
  assert.throws(() =>
    productionEvalRows({ schema: 'unknown' }, { servedSha: sha }, sha)
  );
});
