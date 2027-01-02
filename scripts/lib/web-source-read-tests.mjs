#!/usr/bin/env node
/**
 * Web unit tests that read their inputs from disk, selected by the paths
 * their source names, so PR CI runs them before the merge queue does.
 *
 * `--changed` misses files read outside the import graph. Match changed
 * paths to literals, globs and join/resolve arguments in disk readers.
 * Playwright specs also select one static case from a browser suite.
 *
 * Usage: node scripts/lib/web-source-read-tests.mjs [--list] [--shard=I/N] [changed paths...]
 * With no paths, read the PR diff. Pack by duration once (TIM-234);
 * --list is unsharded and Vitest must not re-shard a packed bin.
 */

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSourceGuardShard } from './ci-source-guard-shard.mjs';

// The CLI runs from the checkout root; Source Validation may load this file
// from a trusted base archive elsewhere on disk.
const REPO_ROOT = process.cwd();
const WEB = 'apps/web/';
const MEDIA_FILE = 'tests/unit/ci/playwright-artifact-secrets.test.ts';
const MEDIA_CASE =
  'keeps configs reporter-safe and always emits JSON flaky status in CI';

/** @param {string} report */
export function mediaGuardPassed(report) {
  for (const file of JSON.parse(report).testResults) {
    if (!file.name.endsWith(`/${MEDIA_FILE}`)) continue;
    for (const test of file.assertionResults)
      if (test.title === MEDIA_CASE && test.status === 'passed') return true;
  }
  return false;
}

function runMediaGuard() {
  const dir = mkdtempSync(join(tmpdir(), 'web-media-'));
  const report = join(dir, 'result.json');
  try {
    const args = sourceReadRunnerArgs([MEDIA_FILE]);
    args.push(
      `--testNamePattern=${MEDIA_CASE}$`,
      '--passWithNoTests=false',
      '--reporter=default',
      '--reporter=json',
      `--outputFile.json=${report}`
    );
    const { status } = spawnSync('pnpm', args, { stdio: 'inherit' });
    if (status !== 0) return status ?? 1;
    if (!mediaGuardPassed(readFileSync(report, 'utf8'))) {
      throw new Error(`Expected Playwright guard did not pass: ${MEDIA_CASE}`);
    }
    return 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Fast prefilter for Source Validation: skip the disk-read catalog walk when
 * nothing in the diff can name a web unit test (native-only or unrelated
 * prose). Superset of paths where {@link selectSourceReadTests} is non-empty;
 * merge-group Unit Tests remain the backstop when web is in the affected set.
 * (JOV-16231 / invariants-REPORT #1.)
 */
export const WEB_SOURCE_READ_GUARD_INPUTS =
  /^(?:apps\/(?:web|console)\/|packages\/|scripts\/|\.github\/(?:workflows|actions|scripts)\/|canon\/|ops\/|config\/|docs\/|(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|turbo\.json|\.nvmrc|\.node-version|repository-docs\.json|README\.md|AGENTS\.md|DESIGN\.md|CHANGELOG\.md)$)/u;

/** @param {string} file repo-relative changed path */
export function pathSelectsWebSourceReadGuard(file) {
  return WEB_SOURCE_READ_GUARD_INPUTS.test(file);
}

const FS_READ =
  /\bfrom\s+['"](?:node:)?fs(?:\/promises)?['"]|require\(\s*['"](?:node:)?fs['"]|\breaddirSync\b|\bglobSync\b|fast-glob/u;
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/u;
// Tests that launch a browser or the Playwright runner need installed
// browsers, which Source Validation's guard step does not provision; they run
// in the web Unit Tests shards instead. playwright-artifact-secrets reads
// every workflow, so without this any workflow edit failed the guard with
// "Executable doesn't exist ... chrome-headless-shell" (#21546, 10-13).
const LAUNCHES_BROWSER =
  /\b(?:chromium|firefox|webkit)\.launch\(|\blaunchPersistentContext\(|['"]playwright['"]\s*,\s*['"]test['"]/u;
const LITERAL = /(['"`])((?:(?!\1)[^\\\n$])*)\1/gu;
const CALL =
  /\b(?:join|resolve)\(((?:[^()'"`]|'[^'\n]*'|"[^"\n]*"|`[^`\n]*`)*)\)/gu;
const ARG_LITERAL = /^(['"`])([^'"`$]*)\1$/u;
const SEGMENT = /^[\w@.()[\]+*-]+$/u;
const SKIP_DIRS = new Set(['node_modules', '.next', 'coverage']);
const BROAD_KEYS = new Set(['', 'apps', 'apps/web', 'packages', 'scripts']);

/** @param {string} dir @param {string[]} out */
function walk(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (TEST_FILE.test(entry.name)) out.push(path);
  }
  return out;
}

/** @param {Set<string>} keys @param {string} raw */
function addKey(keys, raw) {
  const unrooted = raw.replace(/^(?:\.{1,2}\/)+/u, '').replace(/\/+$/u, '');
  const webRelative = unrooted
    .replace(/^@\//u, '')
    .replace(/^apps\/web\//u, '');
  for (const literal of new Set([unrooted, webRelative])) {
    if (!literal || /\s/u.test(literal)) continue;
    const parts = literal.split('/');
    if (!parts.every(part => SEGMENT.test(part))) continue;
    // A workspace root or match-all glob names nearly every path; tests that
    // build paths from it also name the subpath they read.
    if (BROAD_KEYS.has(literal.replace(/(?:\/\*\*?)+$/u, ''))) continue;
    if (/^(?:\*\*?\/)*\*$/u.test(literal)) continue;
    if (parts.length > 1) keys.add(literal);
    // A lone segment is a key only when it is a file name or a route group.
    else if (/\.[a-z]{2,5}$/u.test(literal) || /^\(.+\)$/u.test(literal))
      keys.add(literal);
  }
}

/**
 * Path keys a test source names.
 * @param {string} source
 * @param {string} [test]
 * @returns {Set<string>}
 */
export function pathKeys(source, test) {
  /** @type {Set<string>} */
  const keys = new Set();
  for (const match of source.matchAll(LITERAL)) addKey(keys, match[2]);
  // CALL stops at a nested call, so `join(process.cwd(), 'lib', 'x')` would
  // name no path. The working directory is a root, like any other identifier.
  const calls = source.replaceAll(/\bprocess\.cwd\(\)/gu, 'ROOT');
  for (const match of calls.matchAll(CALL)) {
    const relative =
      /^(?:__dirname|import\.meta\.dirname),\s*(['"])(\.\.?\/[^'"]+)\1$/u.exec(
        match[1].trim()
      );
    if (test && relative) addKey(keys, join(dirname(test), relative[2]));
    /** @type {string[]} */
    const parts = [];
    for (const arg of match[1].split(',').map(part => part.trim())) {
      const literal = ARG_LITERAL.exec(arg);
      if (literal) parts.push(literal[2]);
      else parts.length = 0;
    }
    if (parts.length > 1) addKey(keys, parts.join('/'));
  }
  return keys;
}

/** @param {string} key */
function globPattern(key) {
  const body = key.replace(/[.+()[\]]/gu, '\\$&').replaceAll('*', '[^/]*');
  return new RegExp(`(?:^|/)${body}(?:$|/)`, 'u');
}

/**
 * Whether a changed repo path falls under a key. Keys are matched against the
 * repo path and, for apps/web files, the web-relative path, on whole segments.
 * @param {string} key
 * @param {string} file
 */
export function keyMatches(key, file) {
  const candidates = file.startsWith(WEB)
    ? [file, file.slice(WEB.length)]
    : [file];
  if (key.includes('*')) {
    const pattern = globPattern(key);
    return candidates.some(candidate => pattern.test(candidate));
  }
  return candidates.some(candidate => {
    if (!key.includes('/')) {
      // Bare filenames and route groups match apps/web paths and repo-root
      // files (package.json, turbo.json). They must not match every nested
      // basename outside apps/web (e.g. scripts/*/baseline.json), or
      // swift-arch ratchets falsely select web disk-read tests (JOV-10443).
      const isRepoRootFile = !file.includes('/');
      if (!file.startsWith(WEB) && !isRepoRootFile) return false;
      return basename(candidate) === key || candidate.split('/').includes(key);
    }
    const padded = `/${candidate}`;
    const at = padded.indexOf(`/${key}`);
    if (at === -1) return false;
    const next = padded[at + key.length + 1];
    // An extensionless key ('lib/foo') also names 'lib/foo.ts'.
    return (
      next === undefined ||
      next === '/' ||
      (next === '.' && !basename(key).includes('.'))
    );
  });
}

/**
 * Repo-relative apps/web test files that read the filesystem and do not
 * launch a browser.
 * @param {string} [root]
 */
export function sourceReadTests(root = REPO_ROOT) {
  if (!existsSync(join(root, WEB))) return [];
  return walk(join(root, WEB), [])
    .map(path =>
      path
        .slice(root.length + 1)
        .split('\\')
        .join('/')
    )
    .filter(test => {
      const source = readFileSync(join(root, test), 'utf8');
      return FS_READ.test(source) && !LAUNCHES_BROWSER.test(source);
    })
    .sort();
}

const RELATIVE_IMPORT = /\b(?:from|import)\s*\(?\s*(['"])(\.\.?\/[^'"]+)\1/gu;
const MODULE_EXTENSIONS = ['', '.ts', '.tsx', '.mts', '.js', '.mjs'];
const FILE_KEY = /^[^*]+\/[^/*]+\.[a-z]{2,5}$/u;

/**
 * Path keys named by the modules a test imports by relative path. A test can
 * read the files its sibling data module lists (golden-path-claims.test.ts
 * reads every `source` in golden-path-claims.ts), so those paths select it
 * too. One level only: deeper modules are code, not the test's inventory.
 * #29551 passed PR CI and failed the queue on OnboardingCheckoutClient.tsx.
 * @param {string} root
 * @param {string} test repo-relative test path
 * @param {string} source the test's source
 * @returns {Set<string>}
 */
export function importedPathKeys(root, test, source) {
  /** @type {Set<string>} */
  const keys = new Set();
  for (const match of source.matchAll(RELATIVE_IMPORT)) {
    const base = join(dirname(test), match[2]);
    const module = MODULE_EXTENSIONS.map(ext => `${base}${ext}`).find(
      candidate =>
        candidate.startsWith(WEB) &&
        !TEST_FILE.test(candidate) &&
        /\.[cm]?[jt]sx?$/u.test(candidate) &&
        existsSync(join(root, candidate))
    );
    if (!module) continue;
    // Only whole file paths: a module's directory literals are code paths,
    // and taking them selected 50% more tests on recent main commits.
    for (const key of pathKeys(readFileSync(join(root, module), 'utf8')))
      if (FILE_KEY.test(key)) keys.add(key);
  }
  return keys;
}

/**
 * @param {readonly string[]} changed repo-relative changed paths
 * @param {{ root?: string, tests?: readonly string[] }} [options]
 */
export function selectSourceReadTests(changed, options = {}) {
  const root = options.root ?? REPO_ROOT;
  const tests = options.tests ?? sourceReadTests(root);
  if (changed.length === 0) return [];
  return tests.filter(test => {
    if (changed.includes(test)) return true;
    const source = readFileSync(join(root, test), 'utf8');
    const keys = [
      ...pathKeys(source, test),
      ...importedPathKeys(root, test, source),
    ];
    if (test === 'apps/web/tests/unit/ci/storybook-artifact-contract.test.ts') {
      keys.push('scripts/ci/storybook-surface-matrix.mjs');
    }
    return changed.some(file => keys.some(key => keyMatches(key, file)));
  });
}

/**
 * Measured per-file durations for the disk-read suite, web-relative. Read at
 * module init so a shard's bin never depends on how many files a checkout
 * happens to contain, but tolerant of a missing ledger: unmeasured files then
 * pack at `defaultFileMs` and every worker still agrees on the same bins.
 * @type {{defaultFileMs: number, files: Record<string, number>}}
 */
export const WEB_SOURCE_READ_DURATIONS = (() => {
  const fallback = { defaultFileMs: 700, files: {} };
  try {
    const ledger = JSON.parse(
      readFileSync(
        new URL('./web-source-read-durations.json', import.meta.url),
        'utf8'
      )
    );
    const files = Object.fromEntries(
      Object.entries(ledger.files ?? {}).filter(
        ([, ms]) => Number.isFinite(ms) && ms > 0
      )
    );
    return {
      defaultFileMs:
        Number.isFinite(ledger.defaultFileMs) && ledger.defaultFileMs > 0
          ? ledger.defaultFileMs
          : fallback.defaultFileMs,
      files,
    };
  } catch {
    return fallback;
  }
})();

/**
 * Packing weight for one file: its measured duration, floored at the ledger's
 * per-file default so sub-default reporter numbers (a trivial file's own test
 * time, not its load cost) never understate what the file costs a shard.
 * @param {string} file web-relative test path
 * @param {{defaultFileMs: number, files: Record<string, number>}} [durations]
 */
export function sourceReadTestWeight(
  file,
  durations = WEB_SOURCE_READ_DURATIONS
) {
  const measured = durations.files[file] ?? (file === MEDIA_FILE ? 16_215 : 0);
  return Math.max(measured, durations.defaultFileMs);
}

/**
 * Longest-processing-time packing of `selected` into `count` bins: deepest
 * files first, each onto the currently lightest bin. Deterministic, so every
 * shard computes the same bins from the same selection.
 * @param {readonly string[]} selected web-relative test paths
 * @param {number} count
 * @param {{defaultFileMs: number, files: Record<string, number>}} [durations]
 * @returns {string[][]} exactly `count` bins, in shard order
 */
export function packSourceReadTests(
  selected,
  count,
  durations = WEB_SOURCE_READ_DURATIONS
) {
  const bins = Array.from({ length: Math.max(1, count) }, () => []);
  // Ordinal, not locale, compare: every machine must compute identical bins.
  const byPath = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const ordered = [...new Set(selected)].sort(
    (a, b) =>
      sourceReadTestWeight(b, durations) - sourceReadTestWeight(a, durations) ||
      byPath(a, b)
  );
  /** @type {number[]} */
  const loads = bins.map(() => 0);
  for (const file of ordered) {
    let lightest = 0;
    for (let index = 1; index < bins.length; index += 1)
      if (loads[index] < loads[lightest]) lightest = index;
    bins[lightest].push(file);
    loads[lightest] += sourceReadTestWeight(file, durations);
  }
  // Runner order stays deterministic per bin as well as across workers.
  for (const bin of bins) bin.sort(byPath);
  return bins;
}

/**
 * test:fast allows 5s locally and 12s in CI. This guard is the publication
 * hook, so it uses a CI-or-heavier budget. A loaded hook timed out
 * production-config reads at 5s; git-heavy iOS TestFlight selection timed
 * out at 12s when preflight ran this suite alongside script-contracts.
 * Takes an already sharded file set: `--shard` is consumed by `main()`, so
 * forwarding it here would re-split the bin and drop the rest of its files.
 * @param {readonly string[]} selected web-relative test paths
 * @param {Record<string, string | undefined>} [env]
 */
export function sourceReadRunnerArgs(selected, env = process.env) {
  // Honor the existing local resource cap without changing hosted CI policy.
  const localLimit = Number(env.VITEST_LOCAL_MAX_WORKERS);
  const maxWorkers =
    env.CI !== 'true' && Number.isInteger(localLimit) && localLimit >= 1
      ? Math.min(localLimit, 4)
      : 4;
  return [
    '--filter',
    '@jovie/web',
    'run',
    'test:fast',
    '--',
    '--pool=forks',
    `--maxWorkers=${maxWorkers}`,
    '--fileParallelism',
    '--retry=1',
    '--testTimeout=60000',
    ...selected,
  ];
}

/**
 * Web-relative unit paths quarantined by the ledger.
 * @param {string} root
 */
function quarantinedPaths(root) {
  const ledger = join(root, WEB, 'tests/quarantine.json');
  if (!existsSync(ledger)) return new Set();
  const { entries = [] } = JSON.parse(readFileSync(ledger, 'utf8'));
  return new Set(
    entries
      .filter((/** @type {{kind: string}} */ entry) => entry.kind === 'unit')
      .map((/** @type {{path: string}} */ entry) => entry.path)
  );
}

/** @param {string[]} args */
async function main(args) {
  const list = args.includes('--list');
  const shard = parseSourceGuardShard(
    args.find(arg => arg.startsWith('--shard='))?.slice('--shard='.length)
  );
  /** @type {string[] | null} */
  let changed = args.filter(arg => !arg.startsWith('--'));
  if (args.includes('--worktree')) {
    const { changedFiles } = await import('./git-base-ref.mjs');
    const { mergeBase, files } = changedFiles(
      REPO_ROOT,
      process.env.CI_BASE_REF ?? 'origin/main'
    );
    changed = mergeBase
      ? files.flatMap(file =>
          file.previous_filename
            ? [file.previous_filename, file.filename]
            : [file.filename]
        )
      : null;
  } else if (changed.length === 0) {
    const { listAllChangedFiles } = await import('../ci-fast-lanes.mjs');
    // An unreadable diff (null) fails closed onto every source-read test.
    changed = listAllChangedFiles(REPO_ROOT);
  }
  if (
    changed !== null &&
    changed.length > 0 &&
    !changed.some(pathSelectsWebSourceReadGuard)
  ) {
    console.log(
      '[web-source-read-tests] 0 disk-reading web test(s) (diff outside selection roots)'
    );
    return 0;
  }
  const tests =
    changed === null ? sourceReadTests() : selectSourceReadTests(changed);
  const quarantined = quarantinedPaths(REPO_ROOT);
  const selected = tests
    .map(test => test.slice(WEB.length))
    .filter(test => !quarantined.has(test));
  const media =
    !selected.includes(MEDIA_FILE) &&
    (changed === null ||
      changed.some(file =>
        /^apps\/web\/tests\/.+\.spec\.[cm]?[jt]sx?$/u.test(file)
      ));
  if (media) selected.push(MEDIA_FILE);
  console.log(
    `[web-source-read-tests] ${selected.length} disk-reading web test(s) name a changed path${shard ? ` (shard ${shard.index}/${shard.count})` : ''}`
  );
  if (list) {
    for (const test of selected) console.log(test);
    return 0;
  }
  const bin = shard
    ? packSourceReadTests(selected, shard.count)[shard.index - 1]
    : selected;
  if (shard)
    console.log(
      `[web-source-read-tests] shard ${shard.index}/${shard.count} runs ${bin.length}/${selected.length} packed file(s)`
    );
  const status = media && bin.includes(MEDIA_FILE) ? runMediaGuard() : 0;
  const files = media ? bin.filter(file => file !== MEDIA_FILE) : bin;
  if (files.length === 0) return status;
  const result = spawnSync('pnpm', sourceReadRunnerArgs(files, process.env), {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  return status || (result.status ?? 1);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  void main(process.argv.slice(2)).then(code => {
    process.exitCode = code ?? 0;
  });
}
