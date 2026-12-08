import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  formatEnCountLabel,
  selectEnPluralForm,
} from '@/lib/utils/date-formatting';
import {
  BASELINE_PATH,
  collectMatches,
  countByRule,
} from '../../../scripts/lint-date-plural-copy.mjs';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');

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

  it('lint CLI passes shrink-only guard', () => {
    const out = execFileSync('node', ['scripts/lint-date-plural-copy.mjs'], {
      cwd: webRoot,
      encoding: 'utf8',
    });
    expect(out).toMatch(/date-plural-copy guard ok/);
  });

  it('product UI date/plural debt does not exceed baseline', () => {
    const totals = countByRule();

    if (!existsSync(BASELINE_PATH)) {
      writeFileSync(
        BASELINE_PATH,
        `${JSON.stringify(
          {
            _comment:
              'Shrink-only raw date/plural copy in apps/web product UI.',
            ...totals,
            count: totals.toLocaleDateString + totals.manualPlural,
          },
          null,
          2
        )}\n`
      );
    }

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
