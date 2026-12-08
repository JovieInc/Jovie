#!/usr/bin/env node
/**
 * Shrink-only ratchet: ban new `router.push` / `router.replace` calls with
 * string-literal destinations — use `APP_ROUTES` and typed route builders (JOV-17011).
 *
 *   node scripts/lint-router-push-literal.mjs [--list] [--update]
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
  'router-push-literal-ratchet.baseline.json'
);

const ROUTER_LITERAL = /router\.(?:push|replace)\(\s*['`]/;

const SKIP_FILES = /\.(test|stories|spec)\.[cm]?tsx?$/;
const SKIP_DIRS =
  /\/(demo|exp|fixtures|__tests__|node_modules|app\/ui\/|app\/sandbox\/)/;

function listFiles() {
  const out = execFileSync('git', ['ls-files', 'apps/web'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return out
    .split('\n')
    .filter(f => /\.tsx?$/.test(f))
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
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
      if (!ROUTER_LITERAL.test(line)) continue;
      matches.push({
        file,
        line: i + 1,
        snippet: trimmed.slice(0, 120),
      });
    }
  }
  return matches;
}

export function countMatches() {
  return collectMatches().length;
}

function main() {
  const args = new Set(process.argv.slice(2));
  const matches = collectMatches();
  const count = matches.length;

  if (args.has('--list')) {
    for (const m of matches) {
      console.log(`${m.file}:${m.line}  ${m.snippet}`);
    }
    console.log(`router-push-literal: ${count} occurrence(s)`);
  }

  if (args.has('--update')) {
    writeFileSync(
      BASELINE_PATH,
      `${JSON.stringify(
        {
          _comment:
            'Shrink-only count of router.push/replace with string-literal args in apps/web.',
          count,
        },
        null,
        2
      )}\n`
    );
    console.log(`router-push-literal baseline updated (count=${count})`);
    return;
  }

  if (args.has('--list')) return;

  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
  if (count > baseline.count) {
    console.error(
      `router-push-literal regression: ${count} > baseline ${baseline.count}. ` +
        'Use APP_ROUTES or typed builders. `pnpm --filter web run lint:router-push-literal -- --list`'
    );
    process.exit(1);
  }
  if (count < baseline.count) {
    console.log(
      `::notice title=router-push-literal::debt shrank (${count} < ${baseline.count}); run --update to lock in.`
    );
  }
  console.log(`router-push-literal guard ok (${count}/${baseline.count})`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
