import { describe, expect, it } from 'vitest';
import { planMergeGroupBatchBisect } from '../../merge-group-batch-bisect.mjs';

describe('merge-group batch bisect CLI (JOV-18432)', () => {
  it('names one culprit PR and the siblings to re-queue', () => {
    const failing = new Set([3]);
    const decision = planMergeGroupBatchBisect([1, 2, 3, 4, 5], subset =>
      subset.every(n => !failing.has(n))
    );
    expect(decision.culpritPr).toBe(3);
    expect(decision.requeuePrs).toEqual([1, 2, 4, 5]);
    expect(decision.batchFailed).toBe(true);
  });
});
