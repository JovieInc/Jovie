#!/usr/bin/env node
/**
 * Local Company Guards size ratchet.
 *
 * Mirrors JovieInc/ci guards/size.mjs at the pin in
 * .github/workflows/company-guards.yml (`ci-ref`). The hosted job copies
 * scripts/company-guards/size-baseline.json and fails when a tracked source
 * file is over 500 lines and either unbaselined or larger than its ceiling.
 * Publication and affected pushes run this first so that growth fails here
 * instead of as another Company Guards round.
 *
 * A file sitting in the last HEADROOM lines of the cap is the poison
 * condition: it still passes alone, but the next PR that adds a line or two
 * pushes the merge group over the cap and ejects every PR sharing that group
 * (TIM-265, 21 failures across 9 PRs in 14 days). So a change may not grow a
 * non-baselined file into or within that band, and the run reports the
 * headroom each scanned file has left. Splitting the file is the fix; a
 * baseline entry is not.
 *
 * There is no --update. The baseline only shrinks through a reviewed edit.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const LIMIT = 500;
/** Lines left under the cap that still count as poison, not headroom. */
export const HEADROOM = 10;
/** First line count whose file is one small PR away from an ejection. */
export const SPLIT_AT = LIMIT - HEADROOM;
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|py|swift|ex|exs|sh|rb|go|rs)$/;
const SKIP =
  /(^|\/)(node_modules|vendor|dist|build|\.next|Pods)\/|\.gen\.|\.generated\.|\.min\.|\.d\.ts$|lock/;

/** Same trailing-newline count the pinned checker uses (matches `wc -l`). */
export function lineCount(text) {
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

/**
 * @param {readonly string[]} files repo-relative paths
 * @param {(file: string) => string | null} read
 * @param {number} [minLines] smallest count to report (default: over LIMIT)
 * @returns {Record<string, number>} files at or above minLines
 */
export function measure(files, read, minLines = LIMIT + 1) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const file of files) {
    if (!CODE.test(file) || SKIP.test(file)) continue;
    const text = read(file);
    if (text == null) continue;
    const lines = lineCount(text);
    if (lines >= minLines) out[file] = lines;
  }
  return out;
}

/**
 * @param {Record<string, number>} current
 * @param {Record<string, number>} baseline
 * @returns {string[]}
 */
export function compare(current, baseline) {
  const fails = [];
  for (const [file, lines] of Object.entries(current)) {
    if (!(file in baseline)) {
      fails.push(`${file}: ${lines} lines, over ${LIMIT} and not baselined`);
    } else if (lines > baseline[file]) {
      fails.push(`${file}: grew ${baseline[file]} -> ${lines}`);
    }
  }
  return fails;
}

/**
 * Growth that leaves no headroom. A file this close to the cap no longer
 * needs a mistake to redden a merge group, only a second PR; the fix is to
 * split it, never to baseline it (TIM-265). Files already in the band are
 * grandfathered unless this change grows them further, so a one-line repair
 * does not owe a refactor while the next added line has to pay for one.
 *
 * The cap itself counts as the band: a file already at exactly LIMIT has no
 * headroom to give, so any change that leaves it at LIMIT has to be a split
 * too. Growth to LIMIT and growth from LIMIT are the same ejection, and a
 * rule that turns away at the worst case is the rule failing at its purpose.
 *
 * @param {Record<string, number>} current files at or above SPLIT_AT
 * @param {Record<string, number>} previous the same files before this change
 * @param {Record<string, number>} baseline
 * @returns {string[]}
 */
export function guardHeadroom(current, previous, baseline) {
  const fails = [];
  for (const [file, lines] of Object.entries(current)) {
    if (file in baseline || lines > LIMIT) continue;
    const before = previous[file] ?? 0;
    // Below the cap only growth is rejected; at the cap any change that does
    // not shrink the file is rejected, because there is no headroom left.
    if (lines < LIMIT ? lines <= before : lines < before) continue;
    fails.push(
      `${file}: ${lines} lines, ${LIMIT - lines} of headroom under the ${LIMIT}-line cap: split this file, do not baseline it`
    );
  }
  return fails;
}

/**
 * The tightest non-baselined files in the scanned set, so the next author
 * sees the headroom before it runs out.
 *
 * @param {Record<string, number>} current files at or above SPLIT_AT
 * @param {Record<string, number>} baseline
 * @param {number} [limit] entries to report
 * @returns {{ file: string, lines: number, headroom: number }[]}
 */
export function headroom(current, baseline, limit = 3) {
  return Object.entries(current)
    .filter(([file, lines]) => lines <= LIMIT && !(file in baseline))
    .map(([file, lines]) => ({ file, lines, headroom: LIMIT - lines }))
    .sort((a, b) => a.headroom - b.headroom || a.file.localeCompare(b.file))
    .slice(0, limit);
}

/** @param {string} [cwd] */
export function repoRoot(cwd = process.cwd()) {
  return execFileSync('git', ['rev-parse', '--show-toplevel'], {
    cwd,
    encoding: 'utf8',
  }).trim();
}

/** @param {string} root */
export function baselineFile(root) {
  return join(root, 'scripts/company-guards/size-baseline.json');
}

/**
 * @param {{ cwd?: string, baseRef?: string }} [options]
 * @returns {{ fails: string[], count: number, headroom: { file: string, lines: number, headroom: number }[] }}
 */
export function run({ cwd = process.cwd(), baseRef } = {}) {
  const root = repoRoot(cwd);
  /** @param {string[]} args */
  const git = args =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 1 << 26,
    });
  /** @param {string} from @param {string} to */
  const changedFiles = (from, to) =>
    git([
      'diff',
      '--name-only',
      '--no-renames',
      '--diff-filter=AMT',
      '-z',
      from,
      to,
    ])
      .split('\0')
      .filter(Boolean);
  const files = baseRef
    ? changedFiles(git(['merge-base', baseRef, 'HEAD']).trim(), 'HEAD')
    : git(['ls-files', '-z']).split('\0').filter(Boolean);
  const current = measure(files, file => {
    try {
      return readFileSync(join(root, file), 'utf8');
    } catch {
      return null;
    }
  });
  const near = measure(
    files,
    file => {
      try {
        return readFileSync(join(root, file), 'utf8');
      } catch {
        return null;
      }
    },
    SPLIT_AT
  );
  const path = baselineFile(root);
  const baseline = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8'))
    : {};
  const fails = compare(current, baseline);
  const tightest = headroom(near, baseline);
  if (baseRef) {
    // Only the branch's own growth is rejected: a merge group that is already
    // close to the cap must still land, or the near-cap alarm becomes the
    // ejection it exists to prevent. The merged tree still keeps the over-cap
    // check so the group cannot exceed the budget.
    fails.push(
      ...guardHeadroom(
        near,
        measure(
          files,
          file => {
            try {
              return git(['show', `${baseRef}:${file}`]);
            } catch {
              return null;
            }
          },
          SPLIT_AT
        ),
        baseline
      )
    );
    // Independent additions can exceed the limit only in the merge. Match
    // hosted CI's combined source instead of trusting the branch's count.
    const tree = git(['merge-tree', '--write-tree', baseRef, 'HEAD']).trim();
    const changed = changedFiles(baseRef, tree);
    const merged = measure(changed, file => git(['show', `${tree}:${file}`]));
    fails.push(
      ...compare(merged, baseline).map(fail => `merged tree: ${fail}`)
    );
  }
  return {
    fails,
    count: Object.keys(current).length,
    headroom: tightest,
  };
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return import.meta.url === pathToFileURL(entry).href;
  }
}

function main() {
  if (process.argv.includes('--update')) {
    console.error(
      'size-500: --update is refused; edit the baseline only to shrink it'
    );
    process.exit(2);
  }
  const baseIndex = process.argv.indexOf('--base-ref');
  if (baseIndex !== -1 && !process.argv[baseIndex + 1]) {
    console.error('size-500: --base-ref requires a revision');
    process.exit(2);
  }
  const result = run({
    baseRef: baseIndex === -1 ? undefined : process.argv[baseIndex + 1],
  });
  for (const fail of result.fails) console.error(`size-500: ${fail}`);
  for (const { file, lines, headroom: left } of result.headroom)
    console.log(
      `size-500: headroom ${file}: ${lines} lines (${left} left before ${SPLIT_AT})`
    );
  console.log(`size-500: ${result.count} oversize file(s) baselined/seen`);
  if (result.fails.length) process.exit(1);
}

if (invokedDirectly()) main();
