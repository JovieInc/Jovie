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

  it('rejects invalid map metadata', () => {
    const missing = checkUnitShardDurations(null);
    expect(missing.ok).toBe(false);

    const badRuns = checkUnitShardDurations({
      source: { refreshedAt: 'not-a-date', mergeGroupRuns: [] },
      files: {},
    });
    expect(badRuns.ok).toBe(false);
    expect(badRuns.issues.some(line => line.includes('mergeGroupRuns'))).toBe(
      true
    );
    expect(badRuns.issues.some(line => line.includes('refreshedAt'))).toBe(
      true
    );

    const missingHeavy = checkUnitShardDurations(
      {
        source: {
          refreshedAt: '2026-12-01T00:00:00.000Z',
          mergeGroupRuns: [99],
        },
        files: {},
      },
      Date.parse('2026-12-09T00:00:00.000Z')
    );
    expect(missingHeavy.ok).toBe(false);
    expect(missingHeavy.issues.some(line => line.includes('golden-path'))).toBe(
      true
    );
  });
});
