import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  evaluateShrinkOnlyCount,
  SHRINK_ONLY_COUNT_EVENTS,
} from '@/lib/design/shrink-only-count-ratchet';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..', '..', '..', '..', '..');
const BASELINE_PATH = join(__dirname, 'native-title-tooltip.baseline.json');

function countNativeTitleProps(): number {
  const out = execFileSync(
    'rg',
    [
      '-c',
      'title=\\{',
      'apps/web/components',
      'packages/ui',
      '--glob',
      '*.tsx',
      '--glob',
      '!*.test.*',
      '--glob',
      '!*.stories.*',
    ],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  );
  return out
    .trim()
    .split('\n')
    .filter(Boolean)
    .reduce((sum, line) => sum + Number(line.split(':')[1] ?? 0), 0);
}

describe('native title tooltip ratchet (generator rule 14)', () => {
  it('does not grow title={} tooltip usage above baseline', () => {
    const count = countNativeTitleProps();
    if (!existsSync(BASELINE_PATH)) {
      writeFileSync(
        BASELINE_PATH,
        `${JSON.stringify(
          {
            count,
            note: 'Shrink-only; replace with Tooltip primitive when touching sites.',
          },
          null,
          2
        )}\n`
      );
    }
    const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
      count: number;
    };
    const verdict = evaluateShrinkOnlyCount({
      count,
      baseline: baseline.count,
      event: SHRINK_ONLY_COUNT_EVENTS.MERGE_GROUP,
      metric: 'title={} usages',
    });
    expect(verdict.ok, verdict.message).toBe(true);
  });
});
