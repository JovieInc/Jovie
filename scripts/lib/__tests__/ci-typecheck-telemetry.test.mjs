import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  captureTypecheck,
  evaluateCiTypecheckRatchet,
  isRunnerKillExitCode,
  logIndicatesRunnerKill,
  metricsFromLanes,
  resolveCeilings,
} from '../ci-typecheck-telemetry.mjs';

describe('ci-typecheck-telemetry', () => {
  it('handles a warm compiler omitting the unused check phase', () => {
    const result = captureTypecheck(
      'typecheck',
      'Instantiations: 0\nTotal time: 1.33s\nci-peak-kb=100'
    );
    expect(
      metricsFromLanes({
        lanes: [
          { id: 'typecheck', status: 'success', durationMs: 1400, ...result },
        ],
      })
    ).toMatchObject({ checkMs: 0, instantiations: 0 });
  });
  it('sums compiler work and records RSS independently of TS heap size', () => {
    const { typecheckTelemetry } = captureTypecheck(
      'typecheck',
      'Instantiations: 30\nCheck time: 1.02s\nMemory used: 500K\nInstantiations: 12\nCheck time: 2s\nci-peak-kb=900'
    );
    expect(typecheckTelemetry).toEqual({
      peakRssKb: 900,
      diagnostics: { instantiations: 42, checkMs: 3020 },
    });
  });

  it('accepts a tests-only diagnostic receipt', () => {
    const result = captureTypecheck(
      'web-tests-typecheck',
      '[web-test-typecheck:diagnostics] {"phase":"after","metrics":{"instantiations":21,"checkMs":400}}\nci-peak-kb=800'
    );
    expect(
      metricsFromLanes({
        lanes: [
          { id: 'typecheck', status: 'skipped' },
          {
            id: 'web-tests-typecheck',
            status: 'success',
            durationMs: 1100,
            ...result,
          },
        ],
      })
    ).toMatchObject({
      wallTimeMs: 1100,
      peakRssKb: 800,
      instantiations: 21,
      checkMs: 400,
    });
  });

  it('writes the trend before failing on missing data, breaches or kills', () => {
    const dir = mkdtempSync(join(tmpdir(), 'typecheck-'));
    try {
      const lanes = join(dir, 'lanes.json');
      const trend = join(dir, 'trend.jsonl');
      const record = doc => {
        writeFileSync(lanes, JSON.stringify(doc));
        return spawnSync(
          process.execPath,
          [
            join(import.meta.dirname, '../../ci-typecheck-ci-telemetry.mjs'),
            'record',
            '--enforce',
            '--lanes',
            lanes,
            '--output',
            join(dir, 'latest.json'),
            '--trend',
            trend,
          ],
          { encoding: 'utf8' }
        );
      };
      expect(record({ reused: true, lanes: [] }).status).toBe(0);
      const lane = { id: 'typecheck', status: 'success', durationMs: 20 };
      expect(record({ lanes: [lane] }).stderr).toContain('missing metrics');
      const measured = {
        ...lane,
        ...captureTypecheck(
          'typecheck',
          'Instantiations: 2\nCheck time: 0.01s\nci-peak-kb=100'
        ),
      };
      expect(record({ lanes: [measured] }).status).toBe(0);
      expect(
        record({ lanes: [{ ...measured, durationMs: 999999 }] }).status
      ).toBe(1);
      for (const exitCode of [137, 143]) {
        const result = record({
          lanes: [{ ...measured, status: 'failure', exitCode }],
        });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(`exit ${exitCode}`);
      }
      expect(readFileSync(trend, 'utf8').trim().split('\n')).toHaveLength(6);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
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
