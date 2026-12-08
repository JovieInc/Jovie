import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BASELINE_PATH,
  collectMatches,
  countMatches,
} from '../../../scripts/lint-router-push-literal.mjs';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');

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

  it('lint CLI passes shrink-only guard', () => {
    const out = execFileSync('node', ['scripts/lint-router-push-literal.mjs'], {
      cwd: webRoot,
      encoding: 'utf8',
    });
    expect(out).toMatch(/router-push-literal guard ok/);
  });

  it('literal router.push count does not exceed baseline', () => {
    const current = countMatches();

    if (!existsSync(BASELINE_PATH)) {
      writeFileSync(
        BASELINE_PATH,
        `${JSON.stringify(
          {
            _comment:
              'Shrink-only router.push literal count (lint-router-push-literal.mjs).',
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
      `router-push-literal regression: ${current} > ${baseline.count}. ` +
        'Run `pnpm --filter web run lint:router-push-literal -- --list`.'
    ).toBeLessThanOrEqual(baseline.count);
  }, 60_000);
});
