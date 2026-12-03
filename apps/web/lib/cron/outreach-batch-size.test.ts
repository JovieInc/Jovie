import { describe, expect, it } from 'vitest';
import { getOutreachBatchSize } from './outreach-batch-size';

describe('getOutreachBatchSize', () => {
  it('shrinks the batch as the 50-second budget runs out', () => {
    expect(getOutreachBatchSize(0, 1_000)).toBe(10);
    expect(getOutreachBatchSize(0, 30_000)).toBe(5);
    expect(getOutreachBatchSize(0, 40_000)).toBe(0);
  });
});
