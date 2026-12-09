import { describe, expect, it } from 'vitest';
import {
  checkUnitShardDurations,
  REQUIRED_DURATION_FILES,
} from './check-unit-shard-durations.mjs';

describe('checkUnitShardDurations', () => {
  const now = Date.parse('2026-12-09T00:00:00.000Z');

  it('requires refreshedAt, merge runs, and golden-path fixture timing', () => {
    const ok = checkUnitShardDurations(
      {
        source: {
          refreshedAt: '2026-12-01T00:00:00.000Z',
          mergeGroupRuns: [1],
        },
        files: Object.fromEntries(
          REQUIRED_DURATION_FILES.map(file => [file, 12_500])
        ),
      },
      now
    );
    expect(ok.ok).toBe(true);

    const stale = checkUnitShardDurations(
      {
        source: {
          refreshedAt: '2026-10-01T00:00:00.000Z',
          mergeGroupRuns: [1],
        },
        files: {},
      },
      now
    );
    expect(stale.ok).toBe(false);
    expect(stale.issues.some(line => line.includes('refreshedAt'))).toBe(true);
    expect(stale.issues.some(line => line.includes('golden-path'))).toBe(true);
  });
});
