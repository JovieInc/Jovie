import { describe, expect, it } from 'vitest';

import {
  evaluateCiTypecheckRatchet,
  isRunnerKillExitCode,
  logIndicatesRunnerKill,
  metricsFromLanes,
  resolveCeilings,
} from '../ci-typecheck-telemetry.mjs';

describe('ci-typecheck-telemetry', () => {
  it('detects runner kill exit codes', () => {
    expect(isRunnerKillExitCode(137)).toBe(true);
    expect(isRunnerKillExitCode(143)).toBe(true);
    expect(isRunnerKillExitCode(1)).toBe(false);
  });

  it('detects runner kill log patterns', () => {
    expect(
      logIndicatesRunnerKill('Process completed with exit code 137.')
    ).toBe(true);
    expect(
      logIndicatesRunnerKill('runner has received a shutdown signal')
    ).toBe(true);
    expect(logIndicatesRunnerKill('ordinary type error')).toBe(false);
  });

  it('resolves ceilings with margin', () => {
    const ceilings = resolveCeilings({
      marginFraction: 0.1,
      baseline: {
        wallTimeMs: 100000,
        peakRssKb: 1000,
        instantiations: 100,
        checkMs: 50000,
      },
    });
    expect(ceilings.wallTimeMs).toBe(Math.ceil(100000 * 1.1));
    expect(ceilings.instantiations).toBe(Math.ceil(100 * 1.1));
  });

  it('passes ratchet under ceiling', () => {
    const config = {
      marginFraction: 0.1,
      baseline: {
        wallTimeMs: 100000,
        peakRssKb: 1000,
        instantiations: 100,
        checkMs: 50000,
      },
    };
    const result = evaluateCiTypecheckRatchet(
      {
        wallTimeMs: 90000,
        peakRssKb: 900,
        instantiations: 90,
        checkMs: 40000,
      },
      config
    );
    expect(result.status).toBe('pass');
  });

  it('fails ratchet above ceiling', () => {
    const config = {
      marginFraction: 0,
      baseline: {
        wallTimeMs: 100,
        peakRssKb: 100,
        instantiations: 100,
        checkMs: 100,
      },
    };
    const result = evaluateCiTypecheckRatchet(
      { wallTimeMs: 101, peakRssKb: null, instantiations: null, checkMs: null },
      config
    );
    expect(result.status).toBe('fail');
    expect(result.breaches[0].key).toBe('wallTimeMs');
  });

  it('observes when no metrics present', () => {
    const config = {
      marginFraction: 0.1,
      baseline: {
        wallTimeMs: 100000,
        peakRssKb: 1000,
        instantiations: 100,
        checkMs: 50000,
      },
    };
    const result = evaluateCiTypecheckRatchet(
      {
        wallTimeMs: null,
        peakRssKb: null,
        instantiations: null,
        checkMs: null,
      },
      config
    );
    expect(result.status).toBe('observe');
  });

  it('builds metrics from lane results', () => {
    const metrics = metricsFromLanes({
      lanes: [
        { id: 'typecheck', status: 'success', durationMs: 120000 },
        {
          id: 'web-tests-typecheck',
          status: 'success',
          typecheckTelemetry: {
            diagnostics: { instantiations: 42, checkMs: 9000 },
          },
        },
      ],
    });
    expect(metrics.wallTimeMs).toBe(120000);
    expect(metrics.instantiations).toBe(42);
    expect(metrics.checkMs).toBe(9000);
  });
});
