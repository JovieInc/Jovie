#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"scripts/invariants/dsp-chip-ratchet.baseline.json","semantic":"combine-safe"}
/**
 * DSP chip ratchet (Tim 2026-12-05: "consolidate onto one kind of component
 * for how DSPs look").
 *
 * Every DSP mark, pill or stack renders through DspBadge / DspBadgeStack
 * (apps/web/components/atoms/DspBadge.tsx), which wraps the canonical
 * StackableBadgeGroup: tiny network logo, name, muted until hover, stacked
 * with a +N popover. This gate counts JSX usages of the rival DSP atoms per
 * file in non-test, non-story TSX under apps/ and packages/:
 *
 *   DspAvatarStack, DspConnectionPill, DSPButton, PlatformPill, and
 *   DspProviderIcon with `showLabel` (a hand-rolled labelled DSP pill).
 *
 * Counts live in scripts/invariants/dsp-chip-ratchet.baseline.json and may
 * only go down. A new rival usage, or a new file with one, fails.
 *
 *   node scripts/invariants/dsp-chip-ratchet.mjs           check
 *   node scripts/invariants/dsp-chip-ratchet.mjs --write   shrink the ledger (never grows it)
 *   node scripts/invariants/dsp-chip-ratchet.mjs --init    (re)create the ledger from today's tree
 *
 * Never raise the baseline to make a change pass: use DspBadge.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const BASELINE_PATH =
  'scripts/invariants/dsp-chip-ratchet.baseline.json';
export const SCOPES = ['apps', 'packages'];
export const RIVAL_ATOMS = new Set([
  'DspAvatarStack',
  'DspConnectionPill',
  'DSPButton',
  'PlatformPill',
]);
/** Allowed only as a bare icon; with `showLabel` it is a rival pill. */
export const LABELLED_ICON = 'DspProviderIcon';

const EXCLUDED_PATHS = [
  /(^|\/)node_modules\//u,
  /\.d\.ts$/u,
  /(^|\/)__tests__\//u,
  /\.(test|spec|stories)\.[cm]?[jt]sx?$/u,
  /(^|\/)(generated|__generated__)\//u,
  /(^|\/)\.next\//u,
];

export function isScanned(file) {
  return (
    SCOPES.some(scope => file.startsWith(`${scope}/`)) &&
    file.endsWith('.tsx') &&
    !EXCLUDED_PATHS.some(re => re.test(file))
  );
}

/** Rival DSP usages in one file. */
export function countSource(text, file) {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TSX
  );
  let count = 0;
  const visit = node => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const name = node.tagName.getText(source);
      if (RIVAL_ATOMS.has(name)) count += 1;
      else if (
        name === LABELLED_ICON &&
        node.attributes.properties.some(
          prop =>
            ts.isJsxAttribute(prop) &&
            prop.name.getText(source) === 'showLabel' &&
            prop.initializer?.getText(source) !== '{false}'
        )
      )
        count += 1;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  return count;
}

const MARKERS = [...RIVAL_ATOMS, LABELLED_ICON];

/** { file: n } for the given files. */
export function scan(files, read) {
  const found = {};
  for (const file of files) {
    if (!isScanned(file)) continue;
    const text = read(file);
    if (!text || !MARKERS.some(m => text.includes(m))) continue;
    const n = countSource(text, file);
    if (n > 0) found[file] = n;
  }
  return found;
}

export function compare(found, baseline) {
  const violations = [];
  const shrinkable = [];
  const total = Object.values(found).reduce((a, b) => a + b, 0);
  if (total > baseline.total)
    violations.push(
      `${total} hand-rolled DSP usage(s), baseline allows ${baseline.total}. Render DSPs with DspBadge / DspBadgeStack; never raise the baseline.`
    );
  for (const [file, n] of Object.entries(found)) {
    const allowed = baseline.files[file] ?? 0;
    if (n > allowed)
      violations.push(
        `${file} has ${n} hand-rolled DSP usage(s), baseline allows ${allowed}. Use DspBadge / DspBadgeStack.`
      );
  }
  for (const [file, allowed] of Object.entries(baseline.files)) {
    const now = found[file] ?? 0;
    if (now < allowed) shrinkable.push({ file, now, allowed });
  }
  return { violations, shrinkable, total };
}

export function shrink(found, baseline) {
  const files = {};
  for (const [file, allowed] of Object.entries(baseline.files)) {
    const now = found[file] ?? 0;
    if (now > 0) files[file] = Math.min(allowed, now);
  }
  const total = Object.values(files).reduce((a, b) => a + b, 0);
  return { ...baseline, total, files };
}

function trackedFiles() {
  return execFileSync('git', ['ls-files', '-z', ...SCOPES], {
    cwd: ROOT,
    maxBuffer: 1 << 28,
  })
    .toString()
    .split('\0')
    .filter(Boolean);
}

function main() {
  const args = new Set(process.argv.slice(2));
  const read = p => {
    try {
      return readFileSync(resolve(ROOT, p), 'utf8');
    } catch {
      return '';
    }
  };
  const found = scan(trackedFiles(), read);
  const total = Object.values(found).reduce((a, b) => a + b, 0);
  if (args.has('--init')) {
    writeFileSync(
      resolve(ROOT, BASELINE_PATH),
      `${JSON.stringify(
        {
          schema: 'jovie-dsp-chip-ratchet-baseline/v1',
          rule: 'Shrink-only count of rival DSP atom usages (DspAvatarStack, DspConnectionPill, DSPButton, PlatformPill, DspProviderIcon showLabel). Never raise it: migrate to DspBadge / DspBadgeStack. When a count drops, run --write to lock the floor lower.',
          total,
          files: found,
        },
        null,
        2
      )}\n`
    );
    console.log(`dsp-chip-ratchet: baseline written (${total} usages)`);
    return;
  }
  const baseline = JSON.parse(
    readFileSync(resolve(ROOT, BASELINE_PATH), 'utf8')
  );
  if (args.has('--write')) {
    writeFileSync(
      resolve(ROOT, BASELINE_PATH),
      `${JSON.stringify(shrink(found, baseline), null, 2)}\n`
    );
    console.log('dsp-chip-ratchet: baseline shrunk');
    return;
  }
  const { violations, shrinkable } = compare(found, baseline);
  for (const s of shrinkable)
    console.log(
      `dsp-chip-ratchet: ${s.file} is down to ${s.now} from ${s.allowed}; run "node scripts/invariants/dsp-chip-ratchet.mjs --write" to lock it in`
    );
  if (violations.length) {
    for (const v of violations) console.error(`dsp-chip-ratchet: ${v}`);
    process.exit(1);
  }
  console.log(
    `dsp-chip-ratchet: ${total} hand-rolled DSP usage(s), baseline ${baseline.total}`
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main();
