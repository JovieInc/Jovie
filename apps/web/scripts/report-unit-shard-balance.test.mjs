import { describe, expect, it } from 'vitest';
import { reportUnitShardBalance } from './report-unit-shard-balance.mjs';
import { loadDurations } from './vitest-duration-sequencer.mjs';

describe('reportUnitShardBalance', () => {
  it('returns 14 shard loads with peel on by default', () => {
    const report = reportUnitShardBalance(loadDurations(), {
      peelStructuralCi: true,
    });
    expect(report.shardCount).toBe(14);
    expect(report.loads).toHaveLength(14);
    expect(report.spread).toBe(report.max - report.min);
    expect(report.loads.every(entry => entry.shard.endsWith('/14'))).toBe(true);
  });

  it('includes structural CI tests when peel is disabled', () => {
    const peeled = reportUnitShardBalance(loadDurations(), {
      peelStructuralCi: true,
    });
    const legacy = reportUnitShardBalance(loadDurations(), {
      peelStructuralCi: false,
    });
    const peeledFiles = peeled.loads.reduce((sum, s) => sum + s.files, 0);
    const legacyFiles = legacy.loads.reduce((sum, s) => sum + s.files, 0);
    expect(legacyFiles).toBeGreaterThan(peeledFiles);
  });
});
