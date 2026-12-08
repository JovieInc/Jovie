import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BASELINE_PATH,
  countMatches,
} from '../../../scripts/lint-tooltip-shortcut.mjs';

describe('tooltip shortcut ratchet (JOV-17016)', () => {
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
