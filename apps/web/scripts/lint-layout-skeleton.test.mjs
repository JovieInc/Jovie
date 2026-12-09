import { describe, expect, it } from 'vitest';
import { lintLayoutSkeleton } from './lint-layout-skeleton.mjs';

describe('lint-layout-skeleton', () => {
  it('passes on canonical loading shells', () => {
    expect(lintLayoutSkeleton()).toEqual([]);
  });
});
