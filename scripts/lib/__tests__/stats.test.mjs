// ci-lane: script-contract-vitest group=metric-owners-guard
import { describe, expect, it } from 'vitest';

import { percentile, summarize } from '../stats.mjs';

describe('percentile (nearest-rank)', () => {
  it('returns the value at rank ceil(p/100 * n)', () => {
    const ten = [10, 1, 9, 2, 8, 3, 7, 4, 6, 5];
    expect(percentile(ten, 50)).toBe(5);
    expect(percentile(ten, 90)).toBe(9);
    expect(percentile(ten, 95)).toBe(10);
    expect(percentile(ten, 100)).toBe(10);
    expect(percentile(ten, 0)).toBe(1);
    expect(percentile(ten, 1)).toBe(1);
  });

  it('never interpolates', () => {
    expect(percentile([1, 2], 50)).toBe(1);
    expect(percentile([1, 3, 5, 100], 75)).toBe(5);
  });

  it('matches the ci-duration-ratchet method it replaces', async () => {
    const { computePercentile } = await import('../ci-duration-ratchet.mjs');
    const sample = [12, 4, 98, 33, 7, 61, 5, 40, 19, 3, 77];
    for (const p of [1, 25, 50, 75, 90, 95, 99, 100])
      expect(percentile(sample, p)).toBe(computePercentile(sample, p));
  });

  it('ignores non-finite values and does not mutate the input', () => {
    const input = [3, Number.NaN, 1, null, 2, Number.POSITIVE_INFINITY];
    expect(percentile(input, 100)).toBe(3);
    expect(input[0]).toBe(3);
  });

  it('returns null for an empty sample and rejects a bad p', () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile(undefined, 50)).toBeNull();
    expect(() => percentile([1], 101)).toThrow(RangeError);
    expect(() => percentile([1], -1)).toThrow(RangeError);
    expect(() => percentile([1], Number.NaN)).toThrow(RangeError);
  });

  it('summarizes p50, p95 and n', () => {
    expect(summarize([5, 1, 3])).toEqual({ n: 3, p50: 3, p95: 5 });
    expect(summarize([])).toEqual({ n: 0, p50: null, p95: null });
  });
});
