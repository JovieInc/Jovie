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
} from '../../../scripts/lint-native-title.mjs';

describe('native title= ratchet (JOV-17017)', () => {
  it('collectMatches returns structured title= rows in product TSX', () => {
    const matches = collectMatches();
    expect(countMatches()).toBe(matches.length);
    for (const row of matches.slice(0, 5)) {
      expect(row.file).toMatch(/\.tsx$/);
      expect(row.line).toBeGreaterThan(0);
      expect(row.snippet).toContain('title=');
    }
  });

  it('runRatchetCli passes shrink-only guard against repo baseline', () => {
    const logs: string[] = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      logs.push(args.map(String).join(' '));
    });
    try {
      expect(runRatchetCli([])).toBe(0);
      expect(logs.some(line => /native-title guard ok/.test(line))).toBe(true);
    } finally {
      logSpy.mockRestore();
    }
  });

  it('runRatchetCli --list prints a summary line', () => {
    const logs: string[] = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      logs.push(args.map(String).join(' '));
    });
    try {
      runRatchetCli(['--list']);
      expect(logs.some(line => /native-title: \d+ occurrence/.test(line))).toBe(
        true
      );
    } finally {
      logSpy.mockRestore();
    }
  });

  it('runRatchetCli --update writes baseline with comment and count', () => {
    const dir = mkdtempSync(join(tmpdir(), 'native-title-'));
    const baselinePath = join(dir, 'baseline.json');
    const logs: string[] = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      logs.push(args.map(String).join(' '));
    });
    try {
      runRatchetCli(['--update'], { baselinePath });
      expect(logs.some(line => /baseline updated/.test(line))).toBe(true);
      const written = JSON.parse(readFileSync(baselinePath, 'utf8')) as {
        _comment: string;
        count: number;
      };
      expect(written._comment).toContain('Shrink-only');
      expect(written.count).toBe(countMatches());
    } finally {
      logSpy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runRatchetCli reports shrink debt when count is below baseline', () => {
    const dir = mkdtempSync(join(tmpdir(), 'native-title-'));
    const baselinePath = join(dir, 'baseline.json');
    const count = countMatches();
    writeFileSync(
      baselinePath,
      `${JSON.stringify({ count: count + 5 }, null, 2)}\n`
    );
    const logs: string[] = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      logs.push(args.map(String).join(' '));
    });
    try {
      runRatchetCli([], { baselinePath });
      expect(logs.some(line => line.includes('debt shrank'))).toBe(true);
    } finally {
      logSpy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runRatchetCli fails closed on regression', () => {
    const dir = mkdtempSync(join(tmpdir(), 'native-title-'));
    const baselinePath = join(dir, 'baseline.json');
    writeFileSync(baselinePath, `${JSON.stringify({ count: 0 }, null, 2)}\n`);
    const exit = vi.fn((code: number) => {
      throw new Error(`exit:${code}`);
    });
    try {
      expect(() =>
        runRatchetCli([], { baselinePath, exit: exit as never })
      ).toThrow('exit:1');
      expect(exit).toHaveBeenCalledWith(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('title= attribute count does not exceed baseline', () => {
    const current = countMatches();

    if (!existsSync(BASELINE_PATH)) {
      writeFileSync(
        BASELINE_PATH,
        `${JSON.stringify(
          {
            _comment:
              'Shrink-only native title= count (lint-native-title.mjs).',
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
      `native-title regression: ${current} > ${baseline.count}. ` +
        'Run `pnpm --filter web run lint:native-title -- --list`.'
    ).toBeLessThanOrEqual(baseline.count);
  }, 60_000);
});
