import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  formatEnCountLabel,
  selectEnPluralForm,
} from '@/lib/utils/date-formatting';
import {
  BASELINE_PATH,
  collectMatches,
  countByRule,
  runRatchetCli,
} from '../../../scripts/lint-date-plural-copy.mjs';

describe('date/plural copy ratchet (JOV-17012)', () => {
  it('shared plural helpers pick en-US forms', () => {
    expect(selectEnPluralForm(1, { one: 'link', other: 'links' })).toBe('link');
    expect(selectEnPluralForm(2, { one: 'link', other: 'links' })).toBe(
      'links'
    );
    expect(formatEnCountLabel(1, 'Task', 'Tasks')).toBe('1 Task');
    expect(formatEnCountLabel(3, 'release', 'releases')).toBe('3 releases');
  });

  it('collectMatches returns rule-tagged product UI rows', () => {
    const matches = collectMatches();
    const totals = countByRule();
    expect(matches.length).toBe(
      totals.toLocaleDateString + totals.manualPlural
    );
  });

  it('runRatchetCli passes shrink-only guard against committed baseline', () => {
    const code = runRatchetCli([], {
      exit: () => {
        throw new Error('unexpected exit');
      },
    });
    expect(code).toBe(0);
  });

  it('runRatchetCli --list prints rule-tagged rows', () => {
    const logs: string[] = [];
    const originalLog = console.log;
    console.log = (...args: unknown[]) => {
      logs.push(args.map(String).join(' '));
    };
    try {
      expect(runRatchetCli(['--list'])).toBe(0);
      expect(logs.some(line => line.includes('date-plural-copy:'))).toBe(true);
    } finally {
      console.log = originalLog;
    }
  });

  it('runRatchetCli fails when toLocaleDateString exceeds baseline', () => {
    const dir = mkdtempSync(join(tmpdir(), 'date-plural-ratchet-'));
    const baselinePath = join(dir, 'baseline.json');
    const totals = countByRule();
    writeFileSync(
      baselinePath,
      `${JSON.stringify(
        {
          _comment: 'test',
          toLocaleDateString: totals.toLocaleDateString - 1,
          manualPlural: totals.manualPlural,
          count: totals.toLocaleDateString + totals.manualPlural,
        },
        null,
        2
      )}\n`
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

  it('runRatchetCli fails when manualPlural exceeds baseline', () => {
    const dir = mkdtempSync(join(tmpdir(), 'date-plural-ratchet-'));
    const baselinePath = join(dir, 'baseline.json');
    const totals = countByRule();
    writeFileSync(
      baselinePath,
      `${JSON.stringify(
        {
          _comment: 'test',
          toLocaleDateString: totals.toLocaleDateString,
          manualPlural: totals.manualPlural - 1,
          count: totals.toLocaleDateString + totals.manualPlural,
        },
        null,
        2
      )}\n`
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

  it('runRatchetCli --update writes current totals', () => {
    const dir = mkdtempSync(join(tmpdir(), 'date-plural-ratchet-'));
    const baselinePath = join(dir, 'baseline.json');
    const totals = countByRule();
    writeFileSync(
      baselinePath,
      `${JSON.stringify({ _comment: 'test', count: 0 }, null, 2)}\n`
    );

    runRatchetCli(['--update'], { baselinePath });

    const written = JSON.parse(readFileSync(baselinePath, 'utf8')) as {
      toLocaleDateString: number;
      manualPlural: number;
    };
    expect(written.toLocaleDateString).toBe(totals.toLocaleDateString);
    expect(written.manualPlural).toBe(totals.manualPlural);
  });

  it('runRatchetCli logs shrink notice when debt drops below baseline', () => {
    const dir = mkdtempSync(join(tmpdir(), 'date-plural-ratchet-'));
    const baselinePath = join(dir, 'baseline.json');
    const totals = countByRule();
    writeFileSync(
      baselinePath,
      `${JSON.stringify(
        {
          _comment: 'test',
          toLocaleDateString: totals.toLocaleDateString + 1,
          manualPlural: totals.manualPlural + 1,
          count: totals.toLocaleDateString + totals.manualPlural + 2,
        },
        null,
        2
      )}\n`
    );

    const logs: string[] = [];
    const originalLog = console.log;
    console.log = (...args: unknown[]) => {
      logs.push(args.map(String).join(' '));
    };
    try {
      expect(runRatchetCli([], { baselinePath })).toBe(0);
      expect(
        logs.some(line => line.includes('date-plural-copy::debt shrank'))
      ).toBe(true);
    } finally {
      console.log = originalLog;
    }
  });

  it('product UI date/plural debt does not exceed baseline', () => {
    const totals = countByRule();
    const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
      toLocaleDateString: number;
      manualPlural: number;
    };

    expect(
      totals.toLocaleDateString,
      'toLocaleDateString regression'
    ).toBeLessThanOrEqual(baseline.toLocaleDateString);
    expect(totals.manualPlural, 'manualPlural regression').toBeLessThanOrEqual(
      baseline.manualPlural
    );
  }, 60_000);
});
