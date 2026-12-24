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
 * There is no --update. The baseline only shrinks through a reviewed edit.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const LIMIT = 500;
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
 * @returns {Record<string, number>} files over LIMIT
 */
export function measure(files, read) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const file of files) {
    if (!CODE.test(file) || SKIP.test(file)) continue;
    const text = read(file);
    if (text == null) continue;
    const lines = lineCount(text);
    if (lines > LIMIT) out[file] = lines;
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
 * @param {{ cwd?: string, baseRef?: string, combinedOnly?: boolean }} [options]
 * @returns {{ fails: string[], combinedFails: string[], count: number }}
 */
export function run({
  cwd = process.cwd(),
  baseRef,
  combinedOnly = false,
} = {}) {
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
  const path = baselineFile(root);
  const baseline = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8'))
    : {};
  let fails = [];
  let combinedFails = [];
  let count = 0;
  if (!combinedOnly) {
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
    fails = compare(current, baseline);
    count = Object.keys(current).length;
  }
  if (baseRef) {
    // Independent additions can exceed the limit only in the merge. Match
    // hosted CI's combined source instead of trusting the branch's count.
    const tree = mergeTreeOid(git, baseRef);
    const changed = changedFiles(baseRef, tree);
    const merged = measure(changed, file => git(['show', `${tree}:${file}`]));
    if (combinedOnly) count = Object.keys(merged).length;
    combinedFails = compare(merged, baseline).map(
      fail => `merged tree: ${fail}`
    );
    if (!combinedOnly) fails.push(...combinedFails);
  }
  return {
    fails,
    combinedFails,
    count,
  };
}

/**
 * `git merge-tree --write-tree` tree for base + HEAD, including the tree a
 * conflicted merge writes (it exits 1 and prints the oid first).
 * @param {(args: string[]) => string} git
 * @param {string} baseRef
 */
function mergeTreeOid(git, baseRef) {
  try {
    return git(['merge-tree', '--write-tree', baseRef, 'HEAD']).trim();
  } catch (error) {
    const oid = String(error?.stdout ?? '')
      .split('\n')[0]
      .trim();
    if (/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(oid)) return oid;
    throw error;
  }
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
  // --combined-only reports the merged tree (base + head) alone. CI uses it in
  // the tree it checks out, where the working-tree verdict is the pinned
  // guard's job and this mirror's only unique signal is the merge of two
  // independently-compliant PRs (497 + 4 lines merged to 501 on 2026-12-08).
  const combinedOnly = process.argv.includes('--combined-only');
  if (combinedOnly && baseIndex === -1) {
    console.error('size-500: --combined-only requires --base-ref');
    process.exit(2);
  }
  let result;
  try {
    result = run({
      baseRef: baseIndex === -1 ? undefined : process.argv[baseIndex + 1],
      combinedOnly,
    });
  } catch (error) {
    // A shallow or too-old checkout may not have the merge base ref; the pinned
    // guard still runs on the PR diff.
    if (
      combinedOnly &&
      /merge-base|merge-tree|unrelated histories|unknown (?:option|switch)|not a valid object|Not a valid object/i.test(
        String(error?.stderr ?? error?.message ?? error)
      )
    ) {
      console.log(
        '::warning title=size-500 combined tree skipped::git merge-tree --write-tree is unavailable in this checkout'
      );
      process.exit(0);
    }
    throw error;
  }
  const reported = combinedOnly ? result.combinedFails : result.fails;
  for (const fail of reported) console.error(`size-500: ${fail}`);
  // The merge queue holds a head only on this annotation, so a crash in this
  // step is never read as a verdict (scripts/lib/merge-queue-guard-hold.mjs).
  if (combinedOnly && process.env.GITHUB_ACTIONS === 'true')
    for (const fail of reported)
      console.log(`::error title=size-500 combined tree::${fail}`);
  console.log(`size-500: ${result.count} oversize file(s) baselined/seen`);
  if (reported.length) process.exit(1);
}

if (invokedDirectly()) main();
