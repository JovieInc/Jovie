import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BASELINE_PATH,
  collectMatches,
  countMatches,
  runRatchetCli,
} from '../../../scripts/lint-router-push-literal.mjs';

describe('router.push literal ratchet (JOV-17011)', () => {
  it('collectMatches flags string-literal router navigation', () => {
    const matches = collectMatches();
    expect(countMatches()).toBe(matches.length);
    for (const row of matches.slice(0, 3)) {
      expect(row.file).toMatch(/apps\/web\//);
      expect(row.line).toBeGreaterThan(0);
      expect(row.snippet).toMatch(/router\.(?:push|replace)\(/);
    }
  });

  it('runRatchetCli passes shrink-only guard against committed baseline', () => {
    const code = runRatchetCli([], {
      exit: () => {
        throw new Error('unexpected exit');
      },
    });
    expect(code).toBe(0);
  });

  it('runRatchetCli --update writes baseline in a temp dir', () => {
    const dir = mkdtempSync(join(tmpdir(), 'router-push-ratchet-'));
    const baselinePath = join(dir, 'baseline.json');
    const current = countMatches();
    writeFileSync(
      baselinePath,
      `${JSON.stringify({ count: current + 99 }, null, 2)}\n`
    );

    runRatchetCli(['--update'], { baselinePath });

    const written = JSON.parse(readFileSync(baselinePath, 'utf8')) as {
      count: number;
    };
    expect(written.count).toBe(current);
  });

  it('runRatchetCli fails when count exceeds baseline', () => {
    const dir = mkdtempSync(join(tmpdir(), 'router-push-ratchet-'));
    const baselinePath = join(dir, 'baseline.json');
    const current = countMatches();
    writeFileSync(
      baselinePath,
      `${JSON.stringify({ count: current - 1 }, null, 2)}\n`
    );

    let exitCode = 0;
    const code = runRatchetCli([], {
      baselinePath,
      exit: c => {
        exitCode = c;
      },
    });
    expect(code).toBe(1);
    expect(exitCode).toBe(1);
  });

  it('committed baseline exists and count does not exceed it', () => {
    const current = countMatches();
    const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
      count: number;
    };
    expect(
      current,
      `router-push-literal regression: ${current} > ${baseline.count}. ` +
        'Run `pnpm --filter web run lint:router-push-literal -- --list`.'
    ).toBeLessThanOrEqual(baseline.count);
  }, 60_000);
});
