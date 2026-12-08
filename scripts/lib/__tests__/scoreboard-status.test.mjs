import { describe, expect, it } from 'vitest';
import {
  buildShippingSloScoreboard,
  evaluateFreshness,
  evaluateScoreboardCheck,
  summarizeScoreboard,
} from '../scoreboard-status.mjs';

describe('evaluateScoreboardCheck', () => {
  it('never marks reprioritizeTeam when measurement is incomplete or stale', () => {
    for (const input of [
      { complete: false, fresh: true },
      { complete: true, fresh: false, stale: false },
      { complete: true, fresh: false, stale: true },
    ]) {
      const check = evaluateScoreboardCheck({
        key: 'example',
        complete: input.complete,
        fresh: input.fresh,
        stale: input.stale ?? false,
        sampleCount: 5,
        passed: false,
      });
      expect(check.reprioritizeTeam).toBe(false);
      expect(check.status).not.toBe('red');
    }
  });

  it('marks red only when fresh, complete, sampled, and failed', () => {
    const check = evaluateScoreboardCheck({
      key: 'shipping_slo',
      fresh: true,
      complete: true,
      sampleCount: 3,
      minSamples: 1,
      passed: false,
      reasons: ['regression'],
    });
    expect(check).toMatchObject({
      status: 'red',
      trustworthy: true,
      reprioritizeTeam: true,
      action: 'reprioritize',
    });
  });
});

describe('evaluateFreshness', () => {
  const now = Date.parse('2026-12-01T00:00:00Z');

  it('treats missing timestamps as not fresh (not stale)', () => {
    expect(evaluateFreshness(null, { nowMs: now })).toMatchObject({
      fresh: false,
      stale: false,
      missing: true,
    });
  });
});

describe('buildShippingSloScoreboard', () => {
  it('rolls up a measurement_gap pickup check without forcing red', () => {
    const board = buildShippingSloScoreboard({
      evaluation: { regressions: [] },
      summerPickupShare: {
        scoreboard: evaluateScoreboardCheck({
          key: 'summer_pickup_share',
          fresh: false,
          stale: true,
          complete: true,
          sampleCount: 0,
          minSamples: 1,
          passed: null,
        }),
      },
      ciGateTiming: { cohorts: {} },
    });
    expect(board.overallStatus).toBe('stale');
    expect(board.reprioritizeTeam).toBe(false);
    expect(board.fixMeasurementFirst).toBe(true);
  });
});

describe('summarizeScoreboard', () => {
  it('prefers measurement_gap over insufficient_sample when both exist', () => {
    const summary = summarizeScoreboard([
      evaluateScoreboardCheck({
        key: 'a',
        fresh: true,
        complete: true,
        sampleCount: 0,
        minSamples: 5,
        passed: true,
      }),
      evaluateScoreboardCheck({
        key: 'b',
        fresh: true,
        complete: false,
        sampleCount: 0,
        passed: null,
      }),
    ]);
    expect(summary.overallStatus).toBe('measurement_gap');
  });
});
