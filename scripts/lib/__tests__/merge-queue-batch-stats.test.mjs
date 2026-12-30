import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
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
    assert.deepEqual(
      batches.map(batch => batch.length),
      [2, 1]
    );
  });

  it('summarizes median, p95, and max batch sizes', () => {
    const stats = measureLandingBatchSizes([
      { sha: '1', committedAt: '2026-12-29T01:00:00Z', message: 'a (#1)' },
      { sha: '2', committedAt: '2026-12-29T01:00:00Z', message: 'b (#2)' },
      { sha: '3', committedAt: '2026-12-29T01:00:00Z', message: 'c (#3)' },
      { sha: '4', committedAt: '2026-12-28T01:00:00Z', message: 'd (#4)' },
    ]);
    assert.equal(stats.max, 3);
    assert.equal(stats.median, 1);
    assert.equal(stats.p95, 3);
  });
});
