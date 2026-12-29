import { describe, expect, it } from 'vitest';
import {
  groupLandingBatches,
  measureLandingBatchSizes,
} from '../merge-queue-batch-stats.mjs';

describe('merge-queue batch stats (JOV-18432)', () => {
  it('groups same-second squash merges into one landing batch', () => {
    const batches = groupLandingBatches([
      {
        sha: 'aaa',
        committedAt: '2026-12-29T16:45:40Z',
        message: 'feat: one (#1)',
      },
      {
        sha: 'bbb',
        committedAt: '2026-12-29T16:45:40Z',
        message: 'feat: two (#2)',
      },
      {
        sha: 'ccc',
        committedAt: '2026-12-29T16:44:00Z',
        message: 'feat: solo (#3)',
      },
    ]);
    expect(batches.map(batch => batch.length)).toEqual([2, 1]);
  });

  it('summarizes median, p95, and max batch sizes', () => {
    const stats = measureLandingBatchSizes([
      { sha: '1', committedAt: '2026-12-29T01:00:00Z', message: 'a (#1)' },
      { sha: '2', committedAt: '2026-12-29T01:00:00Z', message: 'b (#2)' },
      { sha: '3', committedAt: '2026-12-29T01:00:00Z', message: 'c (#3)' },
      { sha: '4', committedAt: '2026-12-28T01:00:00Z', message: 'd (#4)' },
    ]);
    expect(stats.max).toBe(3);
    expect(stats.median).toBe(1);
    expect(stats.p95).toBe(3);
  });
});
