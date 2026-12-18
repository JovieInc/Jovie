#!/usr/bin/env node
/**
 * node scripts/entitlement-gate-guard.mjs [--check]   fail on a new plan gate that bypasses the entitlement contract
 * node scripts/entitlement-gate-guard.mjs --write     lower the ratchet to today's counts (never raises it)
 * node scripts/entitlement-gate-guard.mjs --bootstrap grandfather every current site (only while no ratchet exists)
 *
 * Entitlements have one owner: apps/web/lib/entitlements (registry.ts for
 * plan values, verdict.ts for the decision, surfaces.ts for presentation).
 * canon/ENTITLEMENTS.md. A gate written as `plan === 'pro'`, `isProPlan()`,
 * `hasAdvancedFeatures()` or a direct `ENTITLEMENT_REGISTRY[...]` read outside
 * that folder drifts the day a feature moves plans. This guard counts those
 * patterns in apps/web source (comments and tests ignored). Grandfathered
 * files live in scripts/lib/entitlement-gate-guard.ratchet.json and only
 * shrink; the paydown job takes them to zero.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RATCHET_PATH = 'scripts/lib/entitlement-gate-guard.ratchet.json';
export const RATCHET_SCHEMA = 'jovie.entitlement-gate-guard-ratchet/v1';

const SCOPE = /^apps\/web\/.+\.(?:ts|tsx|js|jsx|mts|cts)$/u;
const SKIPPED =
  /(?:^|\/)(?:__tests__|tests?|__snapshots__|__mocks__|\.storybook|scripts)\/|\.(?:test|spec|stories|gen|d)\.|^apps\/web\/lib\/entitlements\//u;

const PLAN_NAMES = '(?:free|trial|pro|max|growth|founding)';
// `plan === 'pro'`, `user.plan !== "max"`, `'growth' === plan`, `case 'pro':`
// inside code that names a plan variable is too broad; keep to comparisons.
export const BYPASS_PATTERNS = [
  new RegExp(
    `\\b[\\w.?]*[pP]lan\\w*\\s*[!=]==?\\s*['"\`]${PLAN_NAMES}['"\`]`,
    'gu'
  ),
  new RegExp(
    `['"\`]${PLAN_NAMES}['"\`]\\s*[!=]==?\\s*[\\w.?]*[pP]lan\\w*\\b`,
    'gu'
  ),
  /\bisProPlan\s*\(/gu,
  /\bhasAdvancedFeatures\s*\(/gu,
  /\bENTITLEMENT_REGISTRY\s*(?:\[|\.\s*(?:free|trial|pro|max)\b)/gu,
];

const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//gu;
const LINE_COMMENT = /(^|[^:\\])\/\/.*$/gmu;

export function scannable(path) {
  return SCOPE.test(path) && !SKIPPED.test(path);
}

export function stripComments(text) {
  return text.replace(BLOCK_COMMENT, '').replace(LINE_COMMENT, '$1');
}

export function countIn(text) {
  const code = stripComments(text);
  return BYPASS_PATTERNS.reduce(
    (n, pattern) => n + (code.match(pattern) ?? []).length,
    0
  );
}

export function scan(root, files) {
  const counts = {};
  for (const file of files) {
    if (!scannable(file)) continue;
    let text;
    try {
      text = readFileSync(join(root, file), 'utf8');
    } catch {
      continue;
    }
    const n = countIn(text);
    if (n) counts[file] = n;
  }
  return counts;
}

export function violations(counts, ratchet) {
  return Object.entries(counts)
    .filter(([file, n]) => n > (ratchet[file] ?? 0))
    .map(([file, n]) => ({ file, found: n, allowed: ratchet[file] ?? 0 }));
}

export function tighten(counts, ratchet) {
  const next = {};
  for (const [file, allowed] of Object.entries(ratchet)) {
    const n = counts[file] ?? 0;
    if (n > 0) next[file] = Math.min(allowed, n);
  }
  return Object.fromEntries(Object.entries(next).sort());
}

function root() {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
  });
  return top.status === 0 ? top.stdout.trim() : process.cwd();
}

function trackedFiles(cwd) {
  const out = spawnSync('git', ['ls-files', '-z', 'apps/web'], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  return out.stdout.split('\0').filter(Boolean);
}

export function main(argv = process.argv.slice(2)) {
  const cwd = root();
  const path = join(cwd, RATCHET_PATH);
  const counts = scan(cwd, trackedFiles(cwd));
  const save = entries =>
    writeFileSync(
      path,
      `${JSON.stringify({ schema: RATCHET_SCHEMA, entries }, null, 2)}\n`
    );
  if (argv.includes('--bootstrap')) {
    if (existsSync(path)) {
      console.error(
        'entitlement-gate-guard: ratchet exists; use --write to tighten it'
      );
      return 1;
    }
    save(Object.fromEntries(Object.entries(counts).sort()));
    return 0;
  }
  const ratchet = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8')).entries
    : {};
  if (argv.includes('--write')) {
    save(tighten(counts, ratchet));
    return 0;
  }
  const bad = violations(counts, ratchet);
  if (bad.length) {
    console.error(
      'entitlement-gate-guard: plan gate that bypasses the entitlement contract:'
    );
    for (const v of bad)
      console.error(`  ${v.file}: ${v.found} found, ${v.allowed} allowed`);
    console.error(
      "Gate through decideEntitlement() ('@/lib/entitlements/verdict') on resolved entitlements and present with presentDenial() ('@/lib/entitlements/surfaces'). New features answer the decision tree in canon/ENTITLEMENTS.md and add a FEATURE_CATALOG entry."
    );
    return 1;
  }
  const slack = Object.entries(ratchet).filter(
    ([f, n]) => (counts[f] ?? 0) < n
  ).length;
  if (slack)
    console.log(
      `entitlement-gate-guard: ok; ${slack} grandfathered file(s) can shrink (run --write)`
    );
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exit(main());
