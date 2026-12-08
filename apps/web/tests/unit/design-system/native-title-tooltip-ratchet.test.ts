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

const SKIP_FILES = /\.(test|stories|spec)\.tsx$/;
const TITLE_PROP_PATTERN = /\btitle=\{/g;

function countNativeTitleProps(): number {
  const out = execFileSync('git', ['ls-files', 'apps/web', 'packages/ui'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const files = out
    .split('\n')
    .filter(f => f.endsWith('.tsx') && !SKIP_FILES.test(f));
  let total = 0;
  for (const file of files) {
    let source: string;
    try {
      source = readFileSync(join(REPO_ROOT, file), 'utf8');
    } catch {
      continue;
    }
    for (const line of source.split('\n')) {
      if (!line.includes('title={')) continue;
      TITLE_PROP_PATTERN.lastIndex = 0;
      while (TITLE_PROP_PATTERN.exec(line) !== null) total += 1;
    }
  }
  return total;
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
