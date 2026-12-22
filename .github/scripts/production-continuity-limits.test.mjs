import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  aggregateContinuity,
  DEFAULT_STALE_AFTER_SECONDS,
  FRESHNESS_INCIDENT_CLASS,
  FRESHNESS_TARGET_ID,
  resolveStaleAfterSeconds,
} from './production-continuity.mjs';
import {
  DRIFT_ALERT_COMMIT_AGE_SECONDS,
  DRIFT_ALERT_MAX_COMMITS,
  DRIFT_ALERT_MAX_SECONDS,
  driftBoundSeconds,
  isDriftStale,
} from './production-drift-bounds.mjs';

describe('resolveStaleAfterSeconds (weekly measured limit from the lanes feed)', () => {
  const feed = ageS => async () => ({
    ok: true,
    json: async () => ({
      deployHealth: { limits: { 'JovieInc/Jovie': { ageS } } },
    }),
  });
  const base = {
    limitsUrl: 'https://feed.test/lanes.json',
    repository: 'JovieInc/Jovie',
  };

  it('uses the feed limit when sane and the fallback otherwise', async () => {
    assert.equal(
      await resolveStaleAfterSeconds({ ...base, fetchImpl: feed(9000) }),
      9000
    );
    for (const bad of [10, 999_999, null, 'x'])
      assert.equal(
        await resolveStaleAfterSeconds({ ...base, fetchImpl: feed(bad) }),
        DEFAULT_STALE_AFTER_SECONDS
      );
    assert.equal(
      await resolveStaleAfterSeconds({
        ...base,
        fetchImpl: async () => ({ ok: false }),
      }),
      DEFAULT_STALE_AFTER_SECONDS
    );
    assert.equal(
      await resolveStaleAfterSeconds({
        ...base,
        fetchImpl: async () => {
          throw new Error('down');
        },
      }),
      DEFAULT_STALE_AFTER_SECONDS
    );
    assert.equal(
      await resolveStaleAfterSeconds({ repository: 'JovieInc/Jovie' }),
      DEFAULT_STALE_AFTER_SECONDS
    );
  });
});

describe('production drift alert bounds (JOV-17681)', () => {
  it('caps a looser measured limit at one hour and keeps a tighter one', () => {
    assert.equal(DRIFT_ALERT_MAX_SECONDS, 3600);
    assert.equal(driftBoundSeconds(35_163), 3600);
    assert.equal(driftBoundSeconds(14_760), 3600);
    assert.equal(driftBoundSeconds(1200), 1200);
  });

  it('passes an invalid limit through so arrival evidence stays unknown', () => {
    for (const invalid of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(Object.is(driftBoundSeconds(invalid), invalid), true);
    }
  });

  it('goes stale an hour behind main', () => {
    const boundSeconds = driftBoundSeconds(35_163);
    assert.equal(
      isDriftStale({ ageSeconds: 3540, commits: 4, boundSeconds }),
      false
    );
    assert.equal(
      isDriftStale({ ageSeconds: 3660, commits: 1, boundSeconds }),
      true
    );
  });

  it('goes stale more than five merges behind for half an hour', () => {
    const boundSeconds = 3600;
    assert.equal(DRIFT_ALERT_MAX_COMMITS, 5);
    assert.equal(DRIFT_ALERT_COMMIT_AGE_SECONDS, 1800);
    assert.equal(
      isDriftStale({ ageSeconds: 1740, commits: 6, boundSeconds }),
      false
    );
    assert.equal(
      isDriftStale({ ageSeconds: 1860, commits: 5, boundSeconds }),
      false
    );
    assert.equal(
      isDriftStale({ ageSeconds: 1860, commits: 6, boundSeconds }),
      true
    );
  });

  it('pages the founder as soon as production is stale', () => {
    const stale = {
      id: FRESHNESS_TARGET_ID,
      healthy: false,
      incidentClass: FRESHNESS_INCIDENT_CLASS,
      unshippedCommits: 6,
      unshippedAgeSeconds: 1860,
    };
    const rollup = aggregateContinuity([stale]);
    assert.equal(rollup.status, 'unhealthy');
    assert.equal(rollup.requiresFounderNotification, true);
  });
});
