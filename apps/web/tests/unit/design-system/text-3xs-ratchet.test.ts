import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BASELINE_PATH,
  countMatches,
} from '../../../scripts/lint-text-3xs.mjs';

describe('text-3xs ratchet', () => {
  it('micro-label utility count does not exceed baseline', () => {
    const current = countMatches();

    if (!existsSync(BASELINE_PATH)) {
      writeFileSync(
        BASELINE_PATH,
        `${JSON.stringify(
          {
            _comment: 'Shrink-only text-3xs count (lint-text-3xs.mjs).',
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
      `text-3xs regression: ${current} > ${baseline.count}. ` +
        'Run `pnpm --filter web run lint:text-3xs -- --list`.'
    ).toBeLessThanOrEqual(baseline.count);
  }, 60_000);
});
