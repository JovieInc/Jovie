#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"apps/web/composite-field.baseline.json","semantic":"combine-safe"}
/**
 * Composite-field focus guard.
 *
 * A text input that removes its own focus treatment (`outline-none`,
 * `focus-visible:ring-0`, `[outline:none]`, ...) is only legal when it sits
 * inside the DS `CompositeField` primitive (packages/ui/atoms/composite-field),
 * which draws a pill/radius-following `:focus-within` ring on the container.
 * Anywhere else the input ends up with no visible focus, or with the browser's
 * square default ring inside a rounded pill (the homepage claim field bug,
 * 2026-10-28).
 *
 * It also catches the "borrowed frame" build (Tim, 2026-12-05: the profile Get
 * updates field): an icon or prefix next to a bare, transparent, unrounded,
 * borderless text input, where the parent draws the visual field. Whatever
 * focus such an input paints (the site-wide base ring, `focus-ring-themed`,
 * its own `focus-visible:ring-*`) lands as a square ring around the text box
 * only, never around the icon and the whole field. The fix is the same:
 * CompositeField, or the DS `Input` inside `InputGroup` for an inset icon.
 *
 * And the host-drawn build: a `HostDrawnInput` or `HostDrawnTextarea` text
 * control paints nothing of its own, so outside a CompositeField (or a DS
 * frame that renders one, such as OnboardingToolField) only the site-wide
 * base ring can show, square around the bare text box.
 *
 * Ratchet: existing offenders live in composite-field.baseline.json and the
 * count can only go down. Migrate an offender to CompositeField, then run
 * `--update`. A new offender fails the gate.
 *
 * Usage:
 *   node scripts/lint-composite-field.mjs          # check
 *   node scripts/lint-composite-field.mjs --list   # print offenders
 *   node scripts/lint-composite-field.mjs --update # rewrite the baseline
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = join(here, '..');
const repoRoot = join(webRoot, '..', '..');
export const BASELINE_PATH = join(webRoot, 'composite-field.baseline.json');

const INPUT_TAG =
  /<(?:input|textarea|Input|Textarea|HostDrawnInput|HostDrawnTextarea)\b/g;
/** DS frames that render CompositeField around their children. */
const FRAME_HOSTS = /<(?:CompositeField|OnboardingToolField)\b/;
export const DROPS_OWN_FOCUS =
  /(?:^|[\s'"`:])(?:focus(?:-visible)?:)?(?:outline-none|outline-0|ring-0|shadow-none)(?=[\s'"`!]|$)|\[outline:\s*none\]|focus(?:-visible)?:!?ring-0/;

const NON_TEXT_TYPE =
  /\btype=['"{]*(?:hidden|checkbox|radio|file|range|color|submit|button|image|reset)\b/;

/**
 * A native text control that borrows its parent's frame: transparent fill, no
 * radius and no border of its own. Its focus treatment can only ever be a
 * square box around the text, so it must live inside CompositeField.
 */
export function borrowsFrame(tag) {
  if (!/^<(?:input|textarea)\b/.test(tag)) return false;
  if (NON_TEXT_TYPE.test(tag) || /\bsr-only\b/.test(tag)) return false;
  if (!/\bbg-transparent\b/.test(tag)) return false;
  if (/\brounded(?:-|\b)/.test(tag)) return false;
  const ownBorder =
    /(?:^|[\s'"`])border(?:-(?!0\b|none\b|transparent\b)[\w[/.-]+)?(?=[\s'"`]|$)/;
  return !ownBorder.test(tag);
}

/**
 * A host-drawn text control: it paints no surface or ring, so it needs a
 * CompositeField frame. Hidden, file, range and choice controls are exempt.
 */
export function hostDrawnText(tag) {
  if (!/^<HostDrawn(?:Input|Textarea)\b/.test(tag)) return false;
  if (NON_TEXT_TYPE.test(tag) || /\bvisuallyHidden\b/.test(tag)) return false;
  return !/className=['"{][^'"}]*\b(?:hidden|sr-only)\b/.test(tag);
}

/** @returns {{ line: number, snippet: string }[]} */
export function findOffenders(source) {
  if (/\bCompositeField\b/.test(source) || FRAME_HOSTS.test(source)) {
    return [];
  }
  const offenders = [];
  for (const match of source.matchAll(INPUT_TAG)) {
    const rest = source.slice(match.index, match.index + 1600);
    const end = rest.search(
      /\/>|<\/(?:input|textarea|Input|Textarea|HostDrawnInput|HostDrawnTextarea)>/
    );
    const tag = end === -1 ? rest : rest.slice(0, end);
    const line = source.slice(0, match.index).split('\n').length;
    const snippet = tag.split('\n')[0].trim().slice(0, 80);
    if (borrowsFrame(tag) || hostDrawnText(tag)) {
      offenders.push({ line, snippet });
      continue;
    }
    if (!/focus|outline/.test(tag)) continue;
    if (!DROPS_OWN_FOCUS.test(tag.replace(/\bfocus-visible:ring-2\b/g, ''))) {
      continue;
    }
    // A pure `outline-none` paired with its own visible ring is fine.
    const paintsOwnRing =
      /focus(?:-visible)?:(?:ring-[1-9]|shadow-(?!none)|border-)/.test(tag);
    if (paintsOwnRing && !/focus(?:-visible)?:ring-0/.test(tag)) continue;
    offenders.push({ line, snippet });
  }
  return offenders;
}

function listFiles() {
  const out = execFileSync('git', ['ls-files', 'apps/web', 'packages/ui'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return out
    .split('\n')
    .filter(f => f.endsWith('.tsx'))
    .filter(
      f =>
        !/\.(test|stories|spec)\.tsx$/.test(f) &&
        !/\/(exp|fixtures|__tests__|node_modules)\//.test(f)
    );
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

/** Pure ratchet math: returns the list of problems (empty = pass). */
export function compareToBaseline(counts, baseline) {
  const problems = [];
  for (const [file, count] of Object.entries(counts)) {
    if (count > (baseline[file] ?? 0)) {
      problems.push(
        `${file}: ${count} input(s) drop their own focus treatment or borrow a parent's frame outside CompositeField (baseline ${baseline[file] ?? 0}). Wrap the icon/prefix and the input in <CompositeField> from @jovie/ui/atoms/composite-field (or use the DS Input inside InputGroup for an inset icon) so the focus ring wraps the whole field. A HostDrawnInput or HostDrawnTextarea paints nothing of its own and always needs that frame.`
      );
    }
  }
  return problems;
}

/** Shrink is a notice, never a failure. */
export function shrinkNotices(counts, baseline) {
  return Object.entries(baseline)
    .filter(([file, count]) => (counts[file] ?? 0) < count)
    .map(([file]) => `${file}: debt shrank; run --update to lock it in.`);
}

export function countsOf(current) {
  return Object.fromEntries(
    Object.entries(current).map(([f, o]) => [f, o.length])
  );
}

function main() {
  const args = new Set(process.argv.slice(2));
  const current = collect();
  const counts = countsOf(current);
  if (args.has('--list')) {
    for (const [file, found] of Object.entries(current)) {
      for (const o of found) console.log(`${file}:${o.line}  ${o.snippet}`);
    }
  }
  if (args.has('--update')) {
    writeFileSync(
      BASELINE_PATH,
      `${JSON.stringify({ files: counts }, null, 2)}\n`
    );
    console.log(
      `composite-field baseline updated (${Object.keys(counts).length} files)`
    );
    return;
  }
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')).files;
  for (const notice of shrinkNotices(counts, baseline)) {
    console.log(`::notice title=composite-field::${notice}`);
  }
  const problems = compareToBaseline(counts, baseline);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log(
    `composite-field guard ok (${Object.keys(baseline).length} baselined files)`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
