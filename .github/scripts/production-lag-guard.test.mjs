import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertProductionLagWithinBound,
  DEFAULT_MAX_LAG_MINUTES,
  evaluateProductionLagMinutes,
} from './production-lag-guard.mjs';

const main = 'f'.repeat(40);
const live = 'a'.repeat(40);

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

test('fresh production passes the minute guard without measuring lag', () => {
  const verdict = evaluateProductionLagMinutes({
    liveSha: live,
    compare: { ahead_by: 0, commits: [] },
    nowMs: Date.now(),
    maxLagMinutes: 120,
  });
  assert.equal(verdict.ok, true);
});

test('stale production without commit age stays fail-closed', () => {
  const verdict = evaluateProductionLagMinutes({
    liveSha: live,
    compare: { ahead_by: 2, commits: [] },
    nowMs: Date.now(),
    maxLagMinutes: 120,
  });
  assert.equal(verdict.ok, false);
});

test('assertProductionLagWithinBound returns when production is within the window', () => {
  const nowMs = 1_000_000_000_000;
  const verdict = assertProductionLagWithinBound({
    repository: 'JovieInc/Jovie',
    maxLagMinutes: 120,
    nowMs,
    api: route => {
      if (route.endsWith('/git/ref/heads/main'))
        return { object: { sha: main } };
      if (route.includes('/compare/'))
        return {
          ahead_by: 1,
          commits: [
            {
              commit: {
                committer: {
                  date: new Date(nowMs - 15 * 60_000).toISOString(),
                },
              },
            },
          ],
        };
      throw new Error(route);
    },
    fetchJson: () => ({ commitSha: live }),
  });
  assert.equal(verdict.ok, true);
});

test('assertProductionLagWithinBound throws when lag exceeds the minute cap', () => {
  const nowMs = 1_000_000_000_000;
  assert.throws(
    () =>
      assertProductionLagWithinBound({
        repository: 'JovieInc/Jovie',
        maxLagMinutes: 30,
        nowMs,
        api: route => {
          if (route.endsWith('/git/ref/heads/main'))
            return { object: { sha: main } };
          if (route.includes('/compare/'))
            return {
              ahead_by: 4,
              commits: [
                {
                  commit: {
                    committer: {
                      date: new Date(nowMs - 90 * 60_000).toISOString(),
                    },
                  },
                },
              ],
            };
          throw new Error(route);
        },
        fetchJson: () => ({ commitSha: live }),
      }),
    /lags main/
  );
});

test('assertProductionLagWithinBound throws when main cannot be read', () => {
  assert.throws(
    () =>
      assertProductionLagWithinBound({
        repository: 'JovieInc/Jovie',
        api: () => ({}),
        fetchJson: () => ({ commitSha: live }),
      }),
    /could not read current main/
  );
});

test('assertProductionLagWithinBound surfaces unreadable production build-info', () => {
  assert.throws(
    () =>
      assertProductionLagWithinBound({
        repository: 'JovieInc/Jovie',
        nowMs: Date.now(),
        api: route => {
          if (route.endsWith('/git/ref/heads/main'))
            return { object: { sha: main } };
          throw new Error(route);
        },
        fetchJson: () => {
          throw new Error('build-info down');
        },
      }),
    /unreadable/
  );
});
