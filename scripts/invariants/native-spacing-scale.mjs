#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"scripts/invariants/native-spacing-scale.baseline.json","semantic":"combine-safe"}
/**
 * Native second-spacing-scale detector (JOV-5865, parent JOV-3570).
 *
 * One 4px optical grid, company-wide. Swift (`.padding(N)`, `.padding(.edge, N)`,
 * `spacing: N`) and the Mac/Electron inline CSS strings (`gap: 10px`,
 * `padding: 0 13px`) must not carry a second scale. This script counts the
 * literals that fall off the grid and compares against a shrink-only baseline:
 * growth fails, and source changes must lower the floor when drift is removed.
 *
 * Tiers mirror apps/web/tests/unit/design-system/spacing-scale-ratchet.test.ts:
 *   - conservative (ARMED): literals >= 8 that are not a multiple of 4 —
 *     the values (10, 11, 13, 14, 18, …) that compete with the 8/12/16 seam.
 *   - strict (REPORTED): every literal that is not a multiple of 4, except the
 *     0 / 1 / 2 hairline steps.
 *
 * Locked atoms (ActionButton 28px minimum, type 28/620) are sizes, not spacing
 * literals, and are never matched by these patterns.
 *
 * Usage:
 *   node scripts/invariants/native-spacing-scale.mjs          # human summary
 *   node scripts/invariants/native-spacing-scale.mjs --json   # machine output
 *   node scripts/invariants/native-spacing-scale.mjs --write-baseline
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  evaluateShrinkOnlyCount,
  SHRINK_ONLY_COUNT_STATUSES,
} from '../../apps/web/lib/design/shrink-only-count-ratchet.ts';

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(THIS_DIR, '..', '..');
export const BASELINE_RELATIVE =
  'scripts/invariants/native-spacing-scale.baseline.json';

export const NATIVE_SURFACES = Object.freeze({
  ios: Object.freeze({
    roots: Object.freeze(['apps/ios/Jovie']),
    extensions: Object.freeze(['.swift']),
  }),
  desktop: Object.freeze({
    roots: Object.freeze(['apps/desktop/src']),
    extensions: Object.freeze(['.ts']),
  }),
});

const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  '.build',
  'DerivedData',
]);
const NON_PRODUCT_FILE = /(\.test\.|Tests\.swift$|\.stories\.)/;

// Swift: `.padding(14)`, `.padding(.vertical, 13)`, `spacing: 10`.
const SWIFT_LITERAL =
  /\.padding\(\s*(?:\.[a-zA-Z]+\s*,\s*)?([+-]?\d+(?:\.\d+)?)\s*\)|\bspacing:\s*([+-]?\d+(?:\.\d+)?)\b/g;
// CSS-in-string: `gap: 10px`, `padding: 0 13px`, `margin:4px 10px`.
const CSS_DECLARATION =
  /\b(?:padding|margin|gap|row-gap|column-gap|inset)(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?\s*:\s*([^;{}"'`]+)/g;
const CSS_PX = /([+-]?\d+(?:\.\d+)?)px\b/g;

export function isOffGrid(value) {
  return value % 4 !== 0;
}

export function tierOf(value) {
  value = Math.abs(value);
  if (!isOffGrid(value)) return null;
  if (value >= 8) return 'conservative';
  if (value <= 2) return null;
  return 'strict';
}

function walk(dir, extensions, out) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(full, extensions, out);
    } else if (
      extensions.some(ext => entry.name.endsWith(ext)) &&
      !NON_PRODUCT_FILE.test(entry.name)
    ) {
      out.push(full);
    }
  }
}

export function scanSwiftSource(source) {
  const values = [];
  for (const match of source.matchAll(SWIFT_LITERAL)) {
    values.push(Number(match[1] ?? match[2]));
  }
  return values;
}

export function scanCssSource(source) {
  const values = [];
  for (const declaration of source.matchAll(CSS_DECLARATION)) {
    for (const px of declaration[1].matchAll(CSS_PX)) {
      values.push(Number(px[1]));
    }
  }
  return values;
}

function tally(values) {
  let strict = 0;
  let conservative = 0;
  for (const value of values) {
    const tier = tierOf(value);
    if (tier === null) continue;
    strict += 1;
    if (tier === 'conservative') conservative += 1;
  }
  return { strict, conservative };
}

export function measureNativeSpacingScale(repoRoot = REPO_ROOT) {
  /** @type {Record<string, NativeSpacingCounts>} */
  const surfaces = {};
  for (const [surface, config] of Object.entries(NATIVE_SURFACES)) {
    const files = [];
    for (const root of config.roots) {
      walk(join(repoRoot, root), config.extensions, files);
    }
    files.sort((a, b) => a.localeCompare(b));
    const scan = surface === 'ios' ? scanSwiftSource : scanCssSource;
    let strict = 0;
    let conservative = 0;
    /** @type {Record<string, { conservative: number, strict: number }>} */
    const perFile = {};
    for (const file of files) {
      const counts = tally(scan(readFileSync(file, 'utf8')));
      // strict is a superset of conservative; files list the strict hits.
      if (counts.strict > 0) {
        perFile[relative(repoRoot, file).split('\\').join('/')] = counts;
      }
      strict += counts.strict;
      conservative += counts.conservative;
    }
    surfaces[surface] = {
      strict,
      conservative,
      files: Object.keys(perFile).length,
      perFile,
    };
  }
  return surfaces;
}

export function readBaseline(repoRoot = REPO_ROOT) {
  const path = join(repoRoot, BASELINE_RELATIVE);
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function buildBaseline(measured) {
  /** @type {Record<string, NativeSpacingCounts>} */
  const surfaces = {};
  for (const [surface, result] of Object.entries(measured)) {
    surfaces[surface] = {
      conservative: result.conservative,
      strict: result.strict,
      files: result.files,
    };
  }
  return {
    $comment:
      'Shrink-only floors for off-4px-grid native spacing literals (JOV-5865). conservative (>=8 and not a multiple of 4) is armed: growth fails. strict is reported only. Lower a number when a PR removes drift; never raise one.',
    armed: { conservative: true, strict: false },
    surfaces,
  };
}

/**
 * @typedef {{ conservative: number, strict: number, files?: number, perFile?: Record<string, { conservative: number, strict: number }> }} NativeSpacingCounts
 */

/**
 * Shared event-aware shrink-only verdict on the armed tier; strict is reported.
 * Omitted event uses the shared evaluator's GitHub-event resolution.
 *
 * @param {{
 *   measured: Record<string, NativeSpacingCounts>,
 *   baseline: { surfaces: Record<string, NativeSpacingCounts> } | null,
 *   event?: import('../../apps/web/lib/design/shrink-only-count-ratchet.ts').ShrinkOnlyCountEvent,
 * }} input
 * @returns {{ ok: boolean, issues: string[], warnings: string[] }}
 */
export function evaluateNativeSpacingScale({ measured, baseline, event }) {
  const issues = [];
  const warnings = [];
  for (const [surface, result] of Object.entries(measured)) {
    const floor = baseline?.surfaces?.[surface];
    if (!floor) {
      issues.push(`${surface}: missing baseline entry in ${BASELINE_RELATIVE}`);
      continue;
    }
    const verdict = evaluateShrinkOnlyCount({
      count: result.conservative,
      baseline: floor.conservative,
      event,
      metric: `${surface}: off-grid native spacing literals`,
    });
    if (!verdict.ok) issues.push(verdict.message);
    else if (verdict.status === SHRINK_ONLY_COUNT_STATUSES.UNBASELINED_SHRINK)
      warnings.push(verdict.message);
    if (result.strict > floor.strict) {
      warnings.push(
        `${surface}: strict off-grid literals grew: ${result.strict} > baseline ${floor.strict} (not armed).`
      );
    }
  }
  return { ok: issues.length === 0, issues, warnings };
}

/**
 * Minimal writable-stream sink — NOT NodeJS.Process, whose full shape the
 * tests' `{ stdout: { write }, stderr: { write } }` capture stub could never
 * satisfy under checkJs (TS2345 against the shrink-only baseline).
 *
 * @typedef {{ stdout: { write: (value: string) => void }, stderr: { write: (value: string) => void } }} OutputSink
 */

/**
 * @param {string[]} [args]
 * @param {string} [repoRoot]
 * @param {OutputSink} [output]
 * @returns {number}
 */
export function runNativeSpacingScale(
  args = process.argv.slice(2),
  repoRoot = REPO_ROOT,
  output = process
) {
  const flags = new Set(args);
  const measured = measureNativeSpacingScale(repoRoot);
  if (flags.has('--write-baseline')) {
    writeFileSync(
      join(repoRoot, BASELINE_RELATIVE),
      `${JSON.stringify(buildBaseline(measured), null, 2)}\n`
    );
  }
  const baseline = readBaseline(repoRoot);
  const verdict = evaluateNativeSpacingScale({ measured, baseline });
  if (flags.has('--json')) {
    output.stdout.write(
      `${JSON.stringify({ measured, baseline, verdict }, null, 2)}\n`
    );
  } else {
    for (const [surface, result] of Object.entries(measured)) {
      const floor = baseline?.surfaces?.[surface];
      output.stdout.write(
        `[native-spacing-scale] ${surface}: conservative ${result.conservative}/${floor?.conservative ?? '?'} strict ${result.strict}/${floor?.strict ?? '?'} (${result.files} files)\n`
      );
    }
    for (const warning of verdict.warnings) output.stdout.write(`${warning}\n`);
    for (const issue of verdict.issues) output.stderr.write(`${issue}\n`);
    output.stdout.write(
      `[native-spacing-scale] ${verdict.ok ? 'PASS' : 'FAIL'}\n`
    );
  }
  return verdict.ok ? 0 : 1;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  process.exitCode = runNativeSpacingScale();
}
