#!/usr/bin/env node
/**
 * Micro-type ratchet: `text-3xs` (10px) is for micro-labels only — badges,
 * captions, metadata chips. Growth is shrink-only; use `text-2xs` for readable UI.
 *
 *   node scripts/lint-text-3xs.mjs [--list] [--update]
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = join(here, '..');
const repoRoot = join(webRoot, '..', '..');
export const BASELINE_PATH = join(webRoot, 'text-3xs-ratchet.baseline.json');

const CLASS_PATTERN = /\btext-3xs\b/g;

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
      if (!line.includes('text-3xs')) continue;
      let m;
      CLASS_PATTERN.lastIndex = 0;
      while ((m = CLASS_PATTERN.exec(line)) !== null) {
        matches.push({
          file,
          line: i + 1,
          snippet: line.trim().slice(0, 120),
        });
      }
    }
  }
  return matches;
}

export function countMatches() {
  return collectMatches().length;
}

/**
 * @param {string[]} argv
 * @param {{
 *   baselinePath?: string,
 *   collectMatches?: () => { file: string, line: number, snippet: string }[],
 *   count?: () => number,
 *   log?: (line: string) => void,
 *   error?: (line: string) => void,
 * }} [deps]
 */
export function runLintText3xs(argv = process.argv.slice(2), deps = {}) {
  const args = new Set(argv);
  const collect = deps.collectMatches ?? collectMatches;
  const matches = collect();
  const count = deps.count ? deps.count() : matches.length;
  const baselinePath = deps.baselinePath ?? BASELINE_PATH;
  const log = deps.log ?? console.log;
  const error = deps.error ?? console.error;

  if (args.has('--list')) {
    for (const m of matches) {
      log(`${m.file}:${m.line}  ${m.snippet}`);
    }
    log(`text-3xs: ${count} occurrence(s)`);
  }

  if (args.has('--update')) {
    writeFileSync(
      baselinePath,
      `${JSON.stringify(
        {
          _comment:
            'Shrink-only count of text-3xs class utilities in live apps/web + packages/ui TSX.',
          count,
        },
        null,
        2
      )}\n`
    );
    log(`text-3xs baseline updated (count=${count})`);
    return 0;
  }

  if (args.has('--list')) return 0;

  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  if (count > baseline.count) {
    error(
      `text-3xs regression: ${count} > baseline ${baseline.count}. ` +
        'Prefer text-2xs for readable UI; micro-label use only. `pnpm --filter web run lint:text-3xs -- --list`'
    );
    return 1;
  }
  if (count < baseline.count) {
    log(
      `::notice title=text-3xs::debt shrank (${count} < ${baseline.count}); run --update to lock in.`
    );
  }
  log(`text-3xs guard ok (${count}/${baseline.count})`);
  return 0;
}

function main() {
  const code = runLintText3xs();
  if (code !== 0) process.exit(code);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
