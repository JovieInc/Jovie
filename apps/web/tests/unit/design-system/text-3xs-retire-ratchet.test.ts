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
const BASELINE_PATH = join(__dirname, 'text-3xs-retire.baseline.json');

const CLASS_PATTERN = /\btext-3xs\b/g;
const SKIP_FILES = /\.(test|stories|spec)\.tsx$/;
const SKIP_DIRS =
  /\/(demo|exp|fixtures|__tests__|node_modules|app\/ui\/|app\/sandbox\/|app\/brand\/)/;

/** Same scope as lint-text-3xs / generator rule 11; avoid `rg` (not on CI runners). */
function countText3xs(): number {
  const out = execFileSync('git', ['ls-files', 'apps/web', 'packages/ui'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const files = out
    .split('\n')
    .filter(f => f.endsWith('.tsx'))
    .filter(f => !SKIP_FILES.test(f) && !SKIP_DIRS.test(f));
  let total = 0;
  for (const file of files) {
    let source: string;
    try {
      source = readFileSync(join(REPO_ROOT, file), 'utf8');
    } catch {
      continue;
    }
    for (const line of source.split('\n')) {
      if (!line.includes('text-3xs')) continue;
      CLASS_PATTERN.lastIndex = 0;
      while (CLASS_PATTERN.exec(line) !== null) total += 1;
    }
  }
  return total;
}

describe('text-3xs retire ratchet (generator rule 11)', () => {
  it('does not grow text-3xs usage above baseline', () => {
    const count = countText3xs();
    if (!existsSync(BASELINE_PATH)) {
      writeFileSync(
        BASELINE_PATH,
        `${JSON.stringify({ count, note: 'Shrink-only; lower when removing text-3xs.' }, null, 2)}\n`
      );
    }
    const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
      count: number;
    };
    const verdict = evaluateShrinkOnlyCount({
      count,
      baseline: baseline.count,
      event: SHRINK_ONLY_COUNT_EVENTS.MERGE_GROUP,
      metric: 'text-3xs class usages',
    });
    expect(verdict.ok, verdict.message).toBe(true);
  });
});
