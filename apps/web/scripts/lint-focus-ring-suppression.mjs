#!/usr/bin/env node
/**
 * Action-target focus suppression ratchet.
 *
 * Buttons, links, and menu triggers must keep a visible keyboard focus
 * indicator. ESLint `@jovie/no-raw-focus-ring` catches many cases; this
 * ratchet also flags descendant arbitrary selectors that strip focus rings
 * from action slots (e.g. `[&_[data-slot=common-dropdown-trigger]]:focus-visible:ring-0`).
 *
 * Text inputs that drop their own ring belong in `lint:composite-field` when
 * they sit inside CompositeField.
 *
 * Usage:
 *   node scripts/lint-focus-ring-suppression.mjs
 *   node scripts/lint-focus-ring-suppression.mjs --list
 *   node scripts/lint-focus-ring-suppression.mjs --update
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const {
  findBannedFocusClasses,
} = require('../eslint-rules/no-raw-focus-ring.js');

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = join(here, '..');
const repoRoot = join(webRoot, '..', '..');
export const BASELINE_PATH = join(
  webRoot,
  'focus-ring-suppression.baseline.json'
);

const ACTION_OPEN =
  /<(?:button|a|Link)\b[\s\S]*?\/>|<(?:button|a|Link)\b[\s\S]*?<\/(?:button|a)>/g;
/** Tailwind arbitrary variants that target action slots, e.g. `[&_…trigger…]]:focus-visible:ring-0`. */
const ARBITRARY_ACTION_SUPPRESSION =
  /\[[^\n]{0,240}?(?:dropdown-trigger|role=button|role=link|role=menuitem)[^\n]{0,80}?\]:focus-visible:(?:ring-0|shadow-none)!?/g;

const SKIP_FILES = /\.(test|stories|spec)\.tsx$/;
const SKIP_DIRS = /\/(demo|ui\/dropdowns)\//;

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

function classStringsFromTag(tag) {
  const classes = [];
  const classAttr = /className=(['"`{])([\s\S]*?)\1/.exec(tag);
  if (!classAttr) return classes;
  const raw = classAttr[2];
  if (classAttr[1] === '{') {
    const tpl = /(['"`])([\s\S]*?)\1/g;
    for (const m of raw.matchAll(tpl)) classes.push(m[2]);
  } else {
    classes.push(raw);
  }
  return classes;
}

/** @returns {{ line: number, snippet: string }[]} */
export function findOffenders(source) {
  const offenders = [];
  const lines = source.split('\n');

  for (const match of source.matchAll(ACTION_OPEN)) {
    const tag = match[0].slice(0, 2400);
    const line = source.slice(0, match.index).split('\n').length;
    for (const cls of classStringsFromTag(tag)) {
      if (findBannedFocusClasses(cls, true)) {
        offenders.push({
          line,
          snippet: cls.slice(0, 100).replace(/\s+/g, ' '),
        });
        break;
      }
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const m of line.matchAll(ARBITRARY_ACTION_SUPPRESSION)) {
      offenders.push({ line: i + 1, snippet: m[0].slice(0, 100) });
    }
  }

  return offenders;
}

export function collect() {
  const result = {};
  for (const file of listFiles()) {
    let source;
    try {
      source = readFileSync(join(repoRoot, file), 'utf8');
    } catch {
      continue;
    }
    const found = findOffenders(source);
    if (found.length) result[file] = found;
  }
  return result;
}

export function countsOf(current) {
  return Object.fromEntries(
    Object.entries(current).map(([f, o]) => [f, o.length])
  );
}

export function compareToBaseline(counts, baseline) {
  const problems = [];
  for (const [file, count] of Object.entries(counts)) {
    if (count > (baseline[file] ?? 0)) {
      problems.push(
        `${file}: ${count} action-target focus suppression(s) (baseline ${baseline[file] ?? 0}). Use focus-visible replacement, focus-within on a group, or CompositeField for inputs — do not strip rings from buttons/links/triggers.`
      );
    }
  }
  return problems;
}

function main() {
  const args = new Set(process.argv.slice(2));
  const current = collect();
  const counts = countsOf(current);

  if (args.has('--list')) {
    for (const [file, found] of Object.entries(current)) {
      for (const o of found) console.log(`${file}:${o.line}  ${o.snippet}`);
    }
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    console.log(
      `focus-ring-suppression: ${total} offender(s) in ${Object.keys(counts).length} file(s)`
    );
  }

  if (args.has('--update')) {
    writeFileSync(
      BASELINE_PATH,
      `${JSON.stringify({ files: counts }, null, 2)}\n`
    );
    console.log(
      `focus-ring-suppression baseline updated (${Object.keys(counts).length} files)`
    );
    return;
  }

  if (args.has('--list')) return;

  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')).files;
  const problems = compareToBaseline(counts, baseline);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log(
    `focus-ring-suppression guard ok (${Object.keys(baseline).length} baselined files)`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
