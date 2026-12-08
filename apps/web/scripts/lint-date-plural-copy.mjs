#!/usr/bin/env node
/**
 * Shrink-only ratchet: locale-aware dates and count plurals belong in shared
 * formatters (date-formatting.ts), not ad-hoc UI copy (JOV-17012).
 *
 *   node scripts/lint-date-plural-copy.mjs [--list] [--update]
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
  'date-plural-copy-ratchet.baseline.json'
);

const TO_LOCALE_DATE = /\.toLocaleDateString\s*\(/;
const MANUAL_PLURAL =
  /(?:length|Count|count|total|issues|links|release|visits|items|activities|contacts|videos|entr\w*|slot|mismatch\w*|video\w*)\s*===\s*1\s*\?\s*['"`]/;

const SKIP_FILES = /\.(test|stories|spec)\.[cm]?tsx?$/;
const SKIP_DIRS =
  /\/(demo|exp|fixtures|__tests__|node_modules|app\/ui\/|app\/sandbox\/|app\/brand\/)/;

const PRODUCT_UI = /^(apps\/web\/components\/|apps\/web\/app\/)/;

function listFiles() {
  const out = execFileSync('git', ['ls-files', 'apps/web'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return out
    .split('\n')
    .filter(f => /\.tsx?$/.test(f))
    .filter(f => PRODUCT_UI.test(f))
    .filter(f => !SKIP_FILES.test(f) && !SKIP_DIRS.test(f));
}

function classifyLine(line) {
  const rules = [];
  if (TO_LOCALE_DATE.test(line)) rules.push('toLocaleDateString');
  if (MANUAL_PLURAL.test(line)) rules.push('manualPlural');
  return rules;
}

/** @returns {{ file: string, line: number, rule: string, snippet: string }[]} */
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
      for (const rule of classifyLine(line)) {
        matches.push({
          file,
          line: i + 1,
          rule,
          snippet: trimmed.slice(0, 120),
        });
      }
    }
  }
  return matches;
}

export function countByRule() {
  const totals = { toLocaleDateString: 0, manualPlural: 0 };
  for (const m of collectMatches()) {
    totals[m.rule] = (totals[m.rule] ?? 0) + 1;
  }
  return totals;
}

/** @param {string[]} argv @param {{ baselinePath?: string, exit?: (code: number) => number | void }} [options] */
export function runRatchetCli(argv, options = {}) {
  const baselinePath = options.baselinePath ?? BASELINE_PATH;
  const exit =
    options.exit ??
    /** @type {(code: number) => void} */ (
      code => {
        process.exit(code);
      }
    );

  const args = new Set(argv);
  const matches = collectMatches();
  const totals = countByRule();
  const count = matches.length;

  if (args.has('--list')) {
    for (const m of matches) {
      console.log(`${m.rule}\t${m.file}:${m.line}  ${m.snippet}`);
    }
    console.log(
      `date-plural-copy: ${count} hit(s) (${totals.toLocaleDateString} date, ${totals.manualPlural} plural)`
    );
  }

  if (args.has('--update')) {
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
    writeFileSync(
      baselinePath,
      `${JSON.stringify(
        {
          ...baseline,
          toLocaleDateString: totals.toLocaleDateString,
          manualPlural: totals.manualPlural,
          count,
        },
        null,
        2
      )}\n`
    );
    console.log(
      `date-plural-copy baseline updated (${JSON.stringify(totals)})`
    );
    return 0;
  }

  if (args.has('--list')) return 0;

  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const regressions = [];
  if (totals.toLocaleDateString > baseline.toLocaleDateString) {
    regressions.push(
      `toLocaleDateString ${totals.toLocaleDateString} > ${baseline.toLocaleDateString}`
    );
  }
  if (totals.manualPlural > baseline.manualPlural) {
    regressions.push(
      `manualPlural ${totals.manualPlural} > ${baseline.manualPlural}`
    );
  }
  if (regressions.length) {
    console.error(
      `date-plural-copy regression: ${regressions.join('; ')}. ` +
        '`pnpm --filter web run lint:date-plural-copy -- --list`'
    );
    exit(1);
    return 1;
  }
  const shrank =
    totals.toLocaleDateString < baseline.toLocaleDateString ||
    totals.manualPlural < baseline.manualPlural;
  if (shrank) {
    console.log(
      '::notice title=date-plural-copy::debt shrank; run --update to lock in.'
    );
  }
  console.log(`date-plural-copy guard ok (${JSON.stringify(totals)})`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runRatchetCli(process.argv.slice(2));
}
