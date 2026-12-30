import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { planMergeGroupBatchBisect } from '../../merge-group-batch-bisect.mjs';

describe('merge-group batch bisect CLI (JOV-18432)', () => {
  it('names one culprit PR and the siblings to re-queue', () => {
    const failing = new Set([3]);
    const decision = planMergeGroupBatchBisect([1, 2, 3, 4, 5], subset =>
      subset.every(n => !failing.has(n))
    );
    assert.equal(decision.culpritPr, 3);
    assert.deepEqual(decision.requeuePrs, [1, 2, 4, 5]);
    assert.equal(decision.batchFailed, true);
  });
});
