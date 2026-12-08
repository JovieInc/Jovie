#!/usr/bin/env node
/**
 * Shrink-only ratchet: ban new native `title=` tooltips on product UI — use
 * `Tooltip`, `aria-label`, or visible copy instead (JOV-17017).
 *
 *   node scripts/lint-native-title.mjs [--list] [--update]
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = join(here, '..');
const repoRoot = join(webRoot, '..', '..');
export const BASELINE_PATH = join(
  webRoot,
  'native-title-ratchet.baseline.json'
);

const TITLE_ATTR = /\btitle=/;

const SKIP_FILES = /\.(test|stories|spec)\.tsx$/;
const SKIP_DIRS =
  /\/(demo|exp|fixtures|__tests__|node_modules|app\/ui\/|app\/sandbox\/|app\/brand\/)/;

function listFiles() {
  const out = execFileSync('git', ['ls-files', 'apps/web', 'packages/ui'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return out
    .split('\n')
    .filter(f => f.endsWith('.tsx'))
    .filter(f => !SKIP_FILES.test(f) && !SKIP_DIRS.test(f));
}

/** @returns {{ file: string, line: number, snippet: string }[]} */
export function collectMatches() {
  const matches = [];
  for (const file of listFiles()) {
    let source;
    try {
      source = readFileSync(join(repoRoot, file), 'utf8');
    } catch {
      continue;
    }
    const lines = source.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!TITLE_ATTR.test(line)) continue;
      matches.push({
        file,
        line: i + 1,
        snippet: line.trim().slice(0, 120),
      });
    }
  }
  return matches;
}

export function countMatches() {
  return collectMatches().length;
}

/** @param {string[]} argv @param {{ baselinePath?: string, exit?: (code: number) => never }} [options] */
export function runRatchetCli(argv, options = {}) {
  const baselinePath = options.baselinePath ?? BASELINE_PATH;
  const exit =
    options.exit ??
    /** @type {number} */ (
      code => {
        process.exit(code);
      }
    );

  const args = new Set(argv);
  const matches = collectMatches();
  const count = matches.length;

  if (args.has('--list')) {
    for (const m of matches) {
      console.log(`${m.file}:${m.line}  ${m.snippet}`);
    }
    console.log(`native-title: ${count} occurrence(s)`);
  }

  if (args.has('--update')) {
    writeFileSync(
      baselinePath,
      `${JSON.stringify(
        {
          _comment:
            'Shrink-only count of JSX title= attributes in live apps/web + packages/ui TSX.',
          count,
        },
        null,
        2
      )}\n`
    );
    console.log(`native-title baseline updated (count=${count})`);
    return 0;
  }

  if (args.has('--list')) return 0;

  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  if (count > baseline.count) {
    console.error(
      `native-title regression: ${count} > baseline ${baseline.count}. ` +
        'Use Tooltip or aria-label instead. `pnpm --filter web run lint:native-title -- --list`'
    );
    return exit(1);
  }
  if (count < baseline.count) {
    console.log(
      `::notice title=native-title::debt shrank (${count} < ${baseline.count}); run --update to lock in.`
    );
  }
  console.log(`native-title guard ok (${count}/${baseline.count})`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runRatchetCli(process.argv.slice(2));
}
