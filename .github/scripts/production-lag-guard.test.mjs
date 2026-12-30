import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_MAX_LAG_MINUTES,
  evaluateProductionLagMinutes,
} from './production-lag-guard.mjs';

test('within-minute guard passes while production is only slightly stale', () => {
  const nowMs = 1_000_000_000_000;
  const verdict = evaluateProductionLagMinutes({
    liveSha: 'a'.repeat(40),
    compare: {
      ahead_by: 2,
      commits: [
        {
          commit: {
            committer: { date: new Date(nowMs - 30 * 60_000).toISOString() },
          },
        },
      ],
    },
    nowMs,
    maxLagMinutes: DEFAULT_MAX_LAG_MINUTES,
  });
  assert.equal(verdict.ok, true);
});

test('beyond-minute guard fails when production lacks main for too long', () => {
  const nowMs = 1_000_000_000_000;
  const verdict = evaluateProductionLagMinutes({
    liveSha: 'a'.repeat(40),
    compare: {
      ahead_by: 3,
      commits: [
        {
          commit: {
            committer: { date: new Date(nowMs - 180 * 60_000).toISOString() },
          },
        },
      ],
    },
    nowMs,
    maxLagMinutes: 120,
  });
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /180m/);
});
