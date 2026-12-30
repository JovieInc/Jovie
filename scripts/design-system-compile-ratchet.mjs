#!/usr/bin/env node
/**
 * Compile-time design-system violation inventory (JOV-18482).
 *
 * Finds string-literal className/variant props on canonical primitives where
 * the literal would fail the same guards enforced by @jovie/ui compile-time
 * types. Count may only shrink.
 */
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OFF_BRAND_HEX = /#[0-9a-fA-F]{3,8}\b/;
const OFF_BRAND_RGB = /\b(?:rgb|rgba|hsl|hsla)\s*\(/i;
const OFF_BRAND_ARBITRARY_TAILWIND =
  /\b[a-z][a-z0-9]*(?:-[a-z0-9]+)*-\[[^\]]+\]/i;
const OFF_BRAND_ARBITRARY_PROP = /\[[a-z][a-z0-9-]*:[^\s\]]+\]/i;

function validateDesignClassLiteral(value) {
  const trimmed = value.trim();
  if (!trimmed) return { ok: true };
  if (OFF_BRAND_HEX.test(trimmed)) return { ok: false };
  if (OFF_BRAND_RGB.test(trimmed)) return { ok: false };
  if (
    OFF_BRAND_ARBITRARY_TAILWIND.test(trimmed) ||
    OFF_BRAND_ARBITRARY_PROP.test(trimmed)
  ) {
    return { ok: false };
  }
  return { ok: true };
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB_ROOT = join(ROOT, 'apps/web');
const BASELINE_PATH = join(
  WEB_ROOT,
  'tests/unit/design-system/design-system-compile.baseline.json'
);
const SCAN_DIRS = ['app', 'components'].map(dir => join(WEB_ROOT, dir));
const SOURCE_EXT = /\.tsx?$/;
const SKIP = new Set(['node_modules', '.next', '__tests__']);

const BUTTON_VARIANTS = new Set([
  'primary',
  'secondary',
  'tertiary',
  'ghost',
  'link',
  'frosted',
  'frosted-ghost',
  'frosted-outline',
  'accent',
  'outline',
  'destructive',
  'whitePill',
]);

const BADGE_VARIANTS = new Set([
  'default',
  'secondary',
  'destructive',
  'outline',
  'success',
  'warning',
  'permission-restricted',
  'primary',
  'error',
]);

const PRIMITIVE_OPEN = /<(Button|Badge)\b/g;
const CLASSNAME_LITERAL = /\bclassName\s*=\s*(?:\{\s*)?['"`]([^'"`]+)['"`]/g;
const VARIANT_LITERAL = /\bvariant\s*=\s*['"`]([^'"`]+)['"`]/g;

function walk(dir, out) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const s = statSync(full);
    if (s.isDirectory()) {
      if (SKIP.has(entry)) continue;
      walk(full, out);
    } else if (
      SOURCE_EXT.test(entry) &&
      !/\.(test|spec|stories)\.[tj]sx?$/.test(entry)
    ) {
      out.push(full);
    }
  }
}

/** Slice `<Button …>` / `<Badge …>` opening tags (supports multiline attrs). */
export function extractPrimitiveOpenTags(source) {
  const tags = [];
  for (const match of source.matchAll(PRIMITIVE_OPEN)) {
    const primitive = match[1];
    const start = match.index;
    let index = start;
    let quote = null;
    let braceDepth = 0;
    while (index < source.length) {
      const char = source[index];
      if (quote) {
        if (char === quote && source[index - 1] !== '\\') quote = null;
        index += 1;
        continue;
      }
      if (char === '"' || char === "'" || char === '`') {
        quote = char;
        index += 1;
        continue;
      }
      if (char === '{') {
        braceDepth += 1;
        index += 1;
        continue;
      }
      if (char === '}') {
        braceDepth = Math.max(0, braceDepth - 1);
        index += 1;
        continue;
      }
      if (char === '>' && braceDepth === 0) {
        tags.push({
          primitive,
          snippet: source.slice(start, index + 1),
        });
        break;
      }
      index += 1;
    }
  }
  return tags;
}

function scanFile(file) {
  const relativePath = relative(ROOT, file).split('\\').join('/');
  const source = readFileSync(file, 'utf8');
  if (!PRIMITIVE_OPEN.test(source)) return [];
  PRIMITIVE_OPEN.lastIndex = 0;

  const violations = [];
  for (const { primitive, snippet } of extractPrimitiveOpenTags(source)) {
    const allowed = primitive === 'Badge' ? BADGE_VARIANTS : BUTTON_VARIANTS;

    for (const match of snippet.matchAll(CLASSNAME_LITERAL)) {
      const value = match[1]?.trim();
      if (!value) continue;
      const verdict = validateDesignClassLiteral(value);
      if (!verdict.ok) {
        violations.push({
          id: `${relativePath}\tclassName\t${value}`,
          rule: 'compile-classname',
          value,
        });
      }
    }
    for (const match of snippet.matchAll(VARIANT_LITERAL)) {
      const value = match[1]?.trim();
      if (!value || allowed.has(value)) continue;
      violations.push({
        id: `${relativePath}\tvariant\t${value}`,
        rule: 'compile-variant',
        value,
      });
    }
  }
  return violations;
}

export function collectCompileTimeViolations() {
  const files = [];
  for (const dir of SCAN_DIRS) walk(dir, files);
  const violations = files.flatMap(scanFile);
  const seen = new Set();
  const unique = violations.filter(v => {
    if (seen.has(v.id)) return false;
    seen.add(v.id);
    return true;
  });
  unique.sort((left, right) => left.id.localeCompare(right.id));
  return unique;
}

export function evaluateCompileTimeRatchet(options = {}) {
  const baselinePath = options.baselinePath ?? BASELINE_PATH;
  const violations = collectCompileTimeViolations();
  const count = violations.length;
  const baseline = existsSync(baselinePath)
    ? JSON.parse(readFileSync(baselinePath, 'utf8'))
    : { count: count, ids: [] };
  const allowed = new Set(baseline.ids ?? []);
  const ids = violations.map(v => v.id);
  const newViolations = ids.filter(id => !allowed.has(id));
  const ok = count <= baseline.count && newViolations.length === 0;
  return {
    ok,
    count,
    baselineCount: baseline.count ?? count,
    newViolations,
    ids,
  };
}

function main() {
  if (process.argv.includes('--write-baseline')) {
    const violations = collectCompileTimeViolations();
    const payload = {
      schema: 'jovie.design-system-compile/v1',
      generatedBy: 'scripts/design-system-compile-ratchet.mjs --write-baseline',
      count: violations.length,
      ids: violations.map(v => v.id),
    };
    writeFileSync(BASELINE_PATH, `${JSON.stringify(payload, null, 2)}\n`);
    console.log(
      `[design-system-compile-ratchet] wrote ${payload.count} violations to ${BASELINE_PATH}`
    );
    return;
  }
  const result = evaluateCompileTimeRatchet();
  if (!result.ok) {
    console.error(
      `[design-system-compile-ratchet] FAIL — ${result.count} violations (baseline ${result.baselineCount}, ${result.newViolations.length} new)`
    );
    for (const id of result.newViolations.slice(0, 40)) {
      console.error(`  new: ${id}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log(
    `[design-system-compile-ratchet] PASS — ${result.count} violations (baseline ${result.baselineCount}, 0 new)`
  );
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  main();
}
