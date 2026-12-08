import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BASELINE_PATH,
  countMatches,
} from '../../../scripts/lint-native-title.mjs';

describe('native title= ratchet (JOV-17017)', () => {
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
