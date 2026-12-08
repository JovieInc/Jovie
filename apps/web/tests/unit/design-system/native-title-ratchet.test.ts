import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BASELINE_PATH,
  collectMatches,
  countMatches,
} from '../../../scripts/lint-native-title.mjs';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');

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

  it('lint CLI passes shrink-only guard', () => {
    const out = execFileSync('node', ['scripts/lint-native-title.mjs'], {
      cwd: webRoot,
      encoding: 'utf8',
    });
    expect(out).toMatch(/native-title guard ok/);
  });

  it('lint CLI --list prints a summary line', () => {
    const out = execFileSync(
      'node',
      ['scripts/lint-native-title.mjs', '--list'],
      { cwd: webRoot, encoding: 'utf8' }
    );
    expect(out).toMatch(/native-title: \d+ occurrence/);
  });

  it('lint CLI --update refreshes baseline from current scan', () => {
    const before = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
      count: number;
    };
    const out = execFileSync(
      'node',
      ['scripts/lint-native-title.mjs', '--update'],
      { cwd: webRoot, encoding: 'utf8' }
    );
    expect(out).toMatch(/baseline updated/);
    const after = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
      count: number;
    };
    expect(after.count).toBe(countMatches());
    writeFileSync(
      BASELINE_PATH,
      `${JSON.stringify({ ...after, count: before.count }, null, 2)}\n`
    );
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
