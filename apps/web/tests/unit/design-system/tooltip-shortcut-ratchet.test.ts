import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  BASELINE_PATH,
  collectMatches,
  countMatches,
  runRatchetCli,
} from '../../../scripts/lint-tooltip-shortcut.mjs';

describe('tooltip shortcut ratchet (JOV-17016)', () => {
  it('collectMatches returns stable-shaped rows', () => {
    const matches = collectMatches();
    expect(matches.length).toBe(countMatches());
    for (const row of matches) {
      expect(row).toEqual(
        expect.objectContaining({
          file: expect.stringContaining('apps/'),
          line: expect.any(Number),
          snippet: expect.any(String),
        })
      );
    }
  });

  it('runRatchetCli fails closed when baseline is missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tooltip-shortcut-'));
    const baselinePath = join(dir, 'baseline.json');
    try {
      const exit = vi.fn((code: number) => {
        throw new Error(`exit:${code}`);
      });
      expect(() =>
        runRatchetCli([], { baselinePath, exit: exit as never })
      ).toThrow('exit:1');
      expect(exit).toHaveBeenCalledWith(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runRatchetCli passes shrink-only guard against repo baseline', () => {
    const logs: string[] = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      logs.push(args.map(String).join(' '));
    });
    try {
      expect(runRatchetCli([])).toBe(0);
      expect(logs.some(line => /tooltip-shortcut ratchet ok/.test(line))).toBe(
        true
      );
    } finally {
      logSpy.mockRestore();
    }
  });

  it('runRatchetCli --update writes baseline count', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tooltip-shortcut-'));
    const baselinePath = join(dir, 'baseline.json');
    const logs: string[] = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      logs.push(args.map(String).join(' '));
    });
    try {
      runRatchetCli(['--update'], { baselinePath });
      expect(logs.some(line => /Updated baseline/.test(line))).toBe(true);
      const written = JSON.parse(readFileSync(baselinePath, 'utf8')) as {
        count: number;
      };
      expect(written.count).toBe(countMatches());
    } finally {
      logSpy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runRatchetCli accepts count at or below baseline', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tooltip-shortcut-'));
    const baselinePath = join(dir, 'baseline.json');
    const count = countMatches();
    writeFileSync(
      baselinePath,
      `${JSON.stringify({ count: count + 1 }, null, 2)}\n`
    );
    try {
      expect(runRatchetCli([], { baselinePath })).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('tooltip shortcut count does not exceed baseline', () => {
    const current = countMatches();

    if (!existsSync(BASELINE_PATH)) {
      writeFileSync(
        BASELINE_PATH,
        `${JSON.stringify(
          {
            _comment:
              'Shrink-only tooltip shortcut count (lint-tooltip-shortcut.mjs).',
            count: current,
          },
          null,
          2
        )}\n`
      );
    }

    const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
      count: number;
    };

    expect(
      current,
      `tooltip-shortcut regression: ${current} > ${baseline.count}. ` +
        'Run `pnpm --filter @jovie/web run lint:tooltip-shortcut -- --list`.'
    ).toBeLessThanOrEqual(baseline.count);
  }, 60_000);
});
