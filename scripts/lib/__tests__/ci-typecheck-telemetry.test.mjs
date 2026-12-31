import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  captureTypecheck,
  compilerTimer,
  evaluateCiTypecheckRatchet,
  isRunnerKillExitCode,
  loadRatchetConfig,
  logIndicatesRunnerKill,
  metricsFromLanes,
  OTHER_PACKAGES_KEY,
  resolveCeilings,
  timeSlowPackagesAlone,
  typecheckWorkLane,
  withWorkCount,
} from '../ci-typecheck-telemetry.mjs';

describe('ci-typecheck-telemetry', () => {
  it('measures peak memory on Linux when GNU time exists and runs unwrapped otherwise', () => {
    const linux = compilerTimer('ci-peak-kb=%M', 'linux');
    if (existsSync('/usr/bin/time')) {
      expect(linux).toMatch(
        /^\/usr\/bin\/time -f "ci-peak-kb=%M" \/bin\/sh -c 'exec "\$@"' sh$/
      );
    } else {
      expect(linux).toBe('');
    }
    expect(compilerTimer('ci-peak-kb=%M', 'darwin')).toBe('');
  });

  const config = {
    marginFraction: 0.1,
    lanes: {
      typecheck: { wallTimeMs: 100000, peakRssKb: 1000 },
      'web-tests-typecheck': { wallTimeMs: 200000, peakRssKb: 2000 },
    },
    packages: {
      '@jovie/web': { instantiations: 100, checkMs: 50000 },
      '@jovie/ovie': { instantiations: 70, checkMs: 30000 },
      '@jovie/web#tests': { instantiations: 200, checkMs: 90000 },
    },
    otherPackages: { instantiations: 10, checkMs: 5000 },
  };

  it('handles a warm compiler omitting the unused check phase', () => {
    const result = captureTypecheck(
      'typecheck',
      '@jovie/web:typecheck: Instantiations: 0\n@jovie/web:typecheck: Total time: 1.33s\nci-peak-kb=100'
    );
    expect(
      metricsFromLanes({
        lanes: [
          { id: 'typecheck', status: 'success', durationMs: 1400, ...result },
        ],
      })
    ).toMatchObject({
      checkMs: 0,
      instantiations: 0,
      packages: { '@jovie/web': { instantiations: 0, checkMs: 0 } },
    });
  });

  it('attributes compiler work to each turbo package and records RSS independently of TS heap size', () => {
    const { typecheckTelemetry } = captureTypecheck(
      'typecheck',
      [
        '@jovie/web:typecheck: Instantiations:    30',
        '@jovie/ovie:typecheck: Instantiations: 12',
        '@jovie/web:typecheck: Check time: 1.02s',
        '@jovie/web:typecheck: Memory used: 500K',
        '@jovie/ovie:typecheck: Check time: 2s',
        'ci-peak-kb=900',
      ].join('\n')
    );
    expect(typecheckTelemetry).toEqual({
      peakRssKb: 900,
      diagnostics: { instantiations: 42, checkMs: 3020 },
      packages: {
        '@jovie/web': { instantiations: 30, checkMs: 1020 },
        '@jovie/ovie': { instantiations: 12, checkMs: 2000 },
      },
    });
  });

  it('judges the one-checker count and keeps the timed check time (JOV-17914)', () => {
    const { typecheckTelemetry: timed } = captureTypecheck(
      'typecheck',
      [
        '@jovie/web:typecheck: Instantiations: 130',
        '@jovie/web:typecheck: Check time: 1s',
        '@jovie/ui:typecheck: Instantiations: 9',
        '@jovie/ui:typecheck: Check time: 2s',
        'ci-peak-kb=900',
      ].join('\n')
    );
    const count = [
      '@jovie/web:typecheck: Instantiations: 80',
      '@jovie/web:typecheck: Check time: 30s',
    ];
    const complete = withWorkCount(
      'typecheck',
      timed,
      [...count, '@jovie/ui:typecheck: Instantiations: 5'].join('\n')
    );
    expect(complete).toEqual({
      missing: [],
      telemetry: {
        peakRssKb: 900,
        diagnostics: { instantiations: 85, checkMs: 3000 },
        packages: {
          '@jovie/web': { instantiations: 80, checkMs: 1000 },
          '@jovie/ui': { instantiations: 5, checkMs: 2000 },
        },
      },
    });
    expect(withWorkCount('typecheck', timed, count.join('\n')).missing).toEqual(
      ['@jovie/ui']
    );
    expect(
      withWorkCount(
        'typecheck',
        timed,
        [...count, '@jovie/ui:typecheck: Instantiations: 0'].join('\n')
      ).missing
    ).toEqual(['@jovie/ui']);
  });

  describe('a package slowed by its neighbours', () => {
    const slow = { instantiations: 70, checkMs: 35000 };
    const timed = work => ({
      peakRssKb: 900,
      diagnostics: {
        instantiations: work.instantiations + 100,
        checkMs: work.checkMs + 20000,
      },
      packages: {
        '@jovie/web': { instantiations: 100, checkMs: 20000 },
        '@jovie/ovie': work,
      },
    });
    const alone = seconds =>
      `@jovie/ovie:typecheck: Instantiations: 90\n@jovie/ovie:typecheck: Check time: ${seconds}s`;
    const settle = async (work, result, status = 'success') => {
      const lane = {
        id: 'typecheck',
        status,
        typecheckTelemetry: timed(work),
      };
      const commands = [];
      await timeSlowPackagesAlone(
        [lane],
        async command => {
          commands.push(command);
          return result;
        },
        config
      );
      const telemetry = lane.typecheckTelemetry;
      const verdict = evaluateCiTypecheckRatchet(
        { lane: 'typecheck', packages: telemetry.packages },
        config
      );
      return { commands, telemetry, verdict };
    };

    it('passes when it is within the limit alone, and keeps both times', async () => {
      const { commands, telemetry, verdict } = await settle(slow, {
        code: 0,
        output: alone(21),
      });
      expect(commands).toHaveLength(1);
      expect(commands[0]).toContain('--filter=@jovie/ovie --only --force');
      expect(telemetry.packages['@jovie/ovie']).toEqual({
        instantiations: 70,
        checkMs: 21000,
        besideMs: 35000,
        aloneMs: 21000,
      });
      expect(telemetry.diagnostics.checkMs).toBe(41000);
      expect(verdict.status).toBe('pass');
    });

    it.each([
      ['over the limit alone too', { code: 0, output: alone(34) }],
      ['slower alone', { code: 0, output: alone(40) }],
      ['not measured', { code: 0, output: 'no diagnostics' }],
      ['a failed run', { code: 1, output: alone(21) }],
    ])('still fails: %s', async (_name, result) => {
      const { verdict } = await settle(slow, result);
      expect(verdict).toMatchObject({
        status: 'fail',
        breaches: [{ key: 'checkMs[@jovie/ovie]', ceiling: 33000 }],
      });
    });

    it.each([
      ['within its time', { instantiations: 70, checkMs: 33000 }, 'success'],
      ['more work', { instantiations: 78, checkMs: 35000 }, 'success'],
      ['a lane that failed', slow, 'failure'],
    ])('is not timed again: %s', async (_name, work, status) => {
      const { commands } = await settle(
        work,
        { code: 0, output: alone(1) },
        status
      );
      expect(commands).toEqual([]);
    });
  });

  it('counts the app lane when it ran, else the tests lane', () => {
    const work = { typecheckTelemetry: { packages: { x: {} } } };
    const app = { id: 'typecheck', status: 'success', ...work };
    const tests = { id: 'web-tests-typecheck', status: 'success', ...work };
    expect(typecheckWorkLane([tests, app])).toBe(app);
    expect(typecheckWorkLane([{ ...app, status: 'skipped' }, tests])).toBe(
      tests
    );
    expect(typecheckWorkLane([])).toBeNull();
  });

  it('keeps unprefixed compiler output in the shared other-packages bucket', () => {
    const { typecheckTelemetry } = captureTypecheck(
      'typecheck',
      'Instantiations: 7\nCheck time: 0.5s'
    );
    expect(typecheckTelemetry.packages).toEqual({
      [OTHER_PACKAGES_KEY]: { instantiations: 7, checkMs: 500 },
    });
  });

  it('passes a cold web and cold ovie run that together exceed any single package budget (JOV-17499)', () => {
    const result = evaluateCiTypecheckRatchet(
      {
        lane: 'typecheck',
        wallTimeMs: 90000,
        peakRssKb: 900,
        packages: {
          '@jovie/web': { instantiations: 100, checkMs: 50000 },
          '@jovie/ovie': { instantiations: 70, checkMs: 30000 },
          '@jovie/ui': { instantiations: 4, checkMs: 1000 },
          '@jovie/copy': { instantiations: 5, checkMs: 1000 },
        },
      },
      config
    );
    expect(result.status).toBe('pass');
    expect(result.ceilings.packages[OTHER_PACKAGES_KEY]).toEqual({
      instantiations: 11,
      checkMs: 5500,
    });
  });

  it('fails the package whose own cold work grew', () => {
    const result = evaluateCiTypecheckRatchet(
      {
        lane: 'typecheck',
        wallTimeMs: 90000,
        peakRssKb: 900,
        packages: {
          '@jovie/web': { instantiations: 112, checkMs: 1 },
          '@jovie/ovie': { instantiations: 1, checkMs: 1 },
        },
      },
      config
    );
    expect(result.status).toBe('fail');
    expect(result.breaches).toEqual([
      { key: 'instantiations[@jovie/web]', value: 112, ceiling: 111 },
    ]);
  });

  it('sums packages without their own baseline against otherPackages', () => {
    const result = evaluateCiTypecheckRatchet(
      {
        lane: 'typecheck',
        packages: {
          '@jovie/ui': { instantiations: 6, checkMs: 1 },
          '@jovie/copy': { instantiations: 6, checkMs: 1 },
        },
      },
      config
    );
    expect(result.breaches).toEqual([
      {
        key: `instantiations[${OTHER_PACKAGES_KEY}]`,
        value: 12,
        ceiling: 11,
      },
    ]);
  });

  it('accepts a tests-only diagnostic receipt against its own lane and program budget', () => {
    const result = captureTypecheck(
      'web-tests-typecheck',
      '[web-test-typecheck:diagnostics] {"phase":"after","metrics":{"instantiations":21,"checkMs":400}}\nci-peak-kb=800'
    );
    const metrics = metricsFromLanes({
      lanes: [
        { id: 'typecheck', status: 'skipped' },
        {
          id: 'web-tests-typecheck',
          status: 'success',
          durationMs: 1100,
          ...result,
        },
      ],
    });
    expect(metrics).toMatchObject({
      lane: 'web-tests-typecheck',
      wallTimeMs: 1100,
      peakRssKb: 800,
      instantiations: 21,
      checkMs: 400,
      packages: { '@jovie/web#tests': { instantiations: 21, checkMs: 400 } },
    });
    expect(
      evaluateCiTypecheckRatchet(
        { ...metrics, peakRssKb: 1500, wallTimeMs: 150000 },
        config
      ).status
    ).toBe('pass');
  });

  it('fails a lane without its own wall/RSS baseline', () => {
    const result = evaluateCiTypecheckRatchet(
      { lane: 'unknown-lane', wallTimeMs: 1, packages: {} },
      config
    );
    expect(result.status).toBe('fail');
    expect(result.reason).toBe('no lane baseline for unknown-lane');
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
          '@jovie/web:typecheck: Instantiations: 2\n@jovie/web:typecheck: Check time: 0.01s\nci-peak-kb=100'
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

  it('resolves lane and package ceilings with margin', () => {
    const ceilings = resolveCeilings(config);
    expect(ceilings.lanes.typecheck.wallTimeMs).toBe(Math.ceil(100000 * 1.1));
    expect(ceilings.packages['@jovie/web'].instantiations).toBe(
      Math.ceil(100 * 1.1)
    );
  });

  it('rejects a ratchet file without per-package baselines', () => {
    expect(() =>
      resolveCeilings({ marginFraction: 0.1, lanes: config.lanes })
    ).toThrow('missing packages');
  });

  it('observes when no metrics present', () => {
    const result = evaluateCiTypecheckRatchet(
      { wallTimeMs: null, peakRssKb: null, packages: null },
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
            packages: {
              '@jovie/web#tests': { instantiations: 42, checkMs: 9000 },
            },
          },
        },
      ],
    });
    expect(metrics.wallTimeMs).toBe(120000);
    expect(metrics.instantiations).toBe(42);
    expect(metrics.checkMs).toBe(9000);
  });

  it('keeps a cold main run under the committed ratchet (JOV-17499)', () => {
    const committed = loadRatchetConfig();
    const cold = Object.fromEntries(
      Object.entries(committed.packages).map(([name, work]) => [name, work])
    );
    delete cold['@jovie/web#tests'];
    const result = evaluateCiTypecheckRatchet(
      {
        lane: 'typecheck',
        wallTimeMs: committed.lanes.typecheck.wallTimeMs,
        peakRssKb: committed.lanes.typecheck.peakRssKb,
        packages: { ...cold, '@jovie/ui': committed.otherPackages },
      },
      committed
    );
    expect(result.status).toBe('pass');
  });

  it('keeps the slowest sampled native CI timings at least 1.5x under their ceilings (JOV-8258)', () => {
    // Slowest per-row checkMs across merge-group runs of Dec 22 2026
    // (51106170901 for web and ovie, 51108218506 for the rest).
    const slowest = {
      '@jovie/web': 6174,
      '@jovie/ovie': 2708,
      [OTHER_PACKAGES_KEY]: 2382,
    };
    const { packages } = resolveCeilings(loadRatchetConfig());
    for (const [name, checkMs] of Object.entries(slowest)) {
      expect(packages[name].checkMs, name).toBeGreaterThanOrEqual(
        checkMs * 1.5
      );
    }
  });
});
