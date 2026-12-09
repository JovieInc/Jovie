import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  evaluateCiTypecheckRatchet,
  isRunnerKillExitCode,
  logIndicatesRunnerKill,
  metricsFromLanes,
  resolveCeilings,
} from '../ci-typecheck-telemetry.mjs';

describe('ci-typecheck-telemetry', () => {
  it('detects runner kill exit codes', () => {
    assert.equal(isRunnerKillExitCode(137), true);
    assert.equal(isRunnerKillExitCode(143), true);
    assert.equal(isRunnerKillExitCode(1), false);
  });

  it('detects runner kill log patterns', () => {
    assert.equal(
      logIndicatesRunnerKill('Process completed with exit code 137.'),
      true
    );
    assert.equal(
      logIndicatesRunnerKill('runner has received a shutdown signal'),
      true
    );
    assert.equal(logIndicatesRunnerKill('ordinary type error'), false);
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
    assert.equal(ceilings.wallTimeMs, Math.ceil(100000 * 1.1));
    assert.equal(ceilings.instantiations, Math.ceil(100 * 1.1));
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
    assert.equal(result.status, 'pass');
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
    assert.equal(result.status, 'fail');
    assert.equal(result.breaches[0].key, 'wallTimeMs');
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
    assert.equal(result.status, 'observe');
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
    assert.equal(metrics.wallTimeMs, 120000);
    assert.equal(metrics.instantiations, 42);
    assert.equal(metrics.checkMs, 9000);
  });
});
