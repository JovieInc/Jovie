/**
 * Narrow the local affected gate for `apps/web/lib` source changes.
 *
 * Without this, any changed file under `apps/web/lib` runs all of the web
 * suite. The narrower set is the union of:
 *   - the import graph (`vitest --changed`, what hosted PR checks run),
 *   - disk-reading tests whose path keys match a changed file
 *     (web-source-read-tests.mjs, also run by hosted PR checks),
 *   - every test neither of those can place: folder scans, child processes,
 *     computed imports, browser launches, and disk reads through a helper or
 *     without a path key. They are found by rule, so a new one is included.
 *
 * Every problem throws, and the caller runs the full suite.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  importedPathKeys,
  pathKeys,
  selectSourceReadTests,
  sourceReadTests,
} from './web-source-read-tests.mjs';

const WEB = 'apps/web/';
const LIB = 'apps/web/lib/';
export const NODE_ENVIRONMENT_LIST =
  'apps/web/tests/node-environment-files.json';
export const NODE_ENVIRONMENT_LIST_TESTS = [
  'apps/web/tests/unit/ci/node-environment-dom-free-admission.test.ts',
  'apps/web/tests/unit/ci/node-environment-files.test.ts',
];

const CODE = /\.[cm]?[jt]sx?$/u;
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/u;
const SKIP_DIRS = new Set(['node_modules', '.next', 'coverage']);
const FS_MODULE = /['"](?:node:)?fs(?:\/promises)?['"]/u;
const FOLDER_SCAN =
  /\breaddir(?:Sync)?\b|\bglob(?:Sync)?\b|fast-glob|\bopendir(?:Sync)?\b|\bwalk\w*\(|['"](?:ls-files|grep)['"]/u;
const CHILD_PROCESS = /['"](?:node:)?child_process['"]|['"]execa['"]/u;
const COMPUTED_IMPORT =
  /\b(?:import|importActual(?:<[^>]*>)?)\(\s*(?:\/\*[^*]*\*\/\s*)?(?!['"\s])/u;
const IMPORT =
  /\b(?:from|import)\s*\(?\s*(['"])((?:\.\.?|@|@jovie)\/[^'"]+)\1/gu;
const EXTENSIONS = ['', '.ts', '.tsx', '.mts', '.js', '.mjs', '/index.ts'];
// Product code reaches a test through the import graph. Anything else a test
// imports (helpers, fixtures, repository scripts) may read files for it, and
// so may a product module that scans folders (tooltip-copy-audit.ts).
const PRODUCT_CODE =
  /^(?:packages\/|apps\/web\/(?:app|components|constants|contexts|data|hooks|lib|providers|types)\/)/u;

/** @param {string} root */
function webTests(root) {
  /** @type {string[]} */
  const out = [];
  const visit = (/** @type {string} */ dir) => {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) visit(path);
      else if (TEST_FILE.test(entry.name)) out.push(path);
    }
  };
  visit(WEB.slice(0, -1));
  return out.sort();
}

/**
 * Tests that neither the import graph nor path keys can place.
 * @param {string} root
 */
export function unplacedTests(root) {
  const keyed = new Set(sourceReadTests(root));
  /** @type {Map<string, string>} */
  const sources = new Map();
  const read = (/** @type {string} */ file) => {
    const cached = sources.get(file);
    if (cached !== undefined) return cached;
    const source = readFileSync(join(root, file), 'utf8');
    sources.set(file, source);
    return source;
  };
  const imports = (/** @type {string} */ file) =>
    [...read(file).matchAll(IMPORT)].flatMap(match => {
      const base = match[2].startsWith('@/')
        ? `${WEB}${match[2].slice(2)}`
        : match[2].startsWith('@jovie/')
          ? match[2].replace('@jovie/', 'packages/')
          : join(dirname(file), match[2]);
      const path = EXTENSIONS.map(extension => `${base}${extension}`).find(
        candidate =>
          existsSync(join(root, candidate)) &&
          statSync(join(root, candidate)).isFile()
      );
      return path && CODE.test(path) ? [path] : [];
    });
  const readsThroughHelper = (/** @type {string} */ test) => {
    const seen = new Set([test]);
    const queue = imports(test);
    for (const file of queue) {
      if (seen.has(file)) continue;
      seen.add(file);
      const source = read(file);
      if (PRODUCT_CODE.test(file)) {
        if (FS_MODULE.test(source) && FOLDER_SCAN.test(source)) return true;
        continue;
      }
      if (
        FS_MODULE.test(source) ||
        FOLDER_SCAN.test(source) ||
        CHILD_PROCESS.test(source)
      )
        return true;
      queue.push(...imports(file));
    }
    return false;
  };
  return webTests(root).filter(test => {
    const source = read(test);
    if (
      FOLDER_SCAN.test(source) ||
      CHILD_PROCESS.test(source) ||
      COMPUTED_IMPORT.test(source)
    )
      return true;
    if (!keyed.has(test) && FS_MODULE.test(source)) return true;
    if (
      keyed.has(test) &&
      pathKeys(source, test).size === 0 &&
      importedPathKeys(root, test, source).size === 0
    )
      return true;
    return readsThroughHelper(test);
  });
}

/**
 * Tests for an edit of the node-environment list. Only adding or removing
 * single test files is understood; anything else throws.
 * @param {string} before
 * @param {string} after
 */
export function nodeEnvironmentListTests(before, after) {
  const [old, current] = [before, after].map(text => {
    const list = JSON.parse(text);
    if (
      !Array.isArray(list) ||
      !list.every(entry => typeof entry === 'string') ||
      new Set(list).size !== list.length
    )
      throw new Error('node-environment list is not a list of unique paths');
    return /** @type {string[]} */ (list);
  });
  const edited = [
    ...current.filter(entry => !old.includes(entry)),
    ...old.filter(entry => !current.includes(entry)),
  ];
  const kept = old.filter(entry => current.includes(entry));
  const order = current.filter(entry => old.includes(entry));
  if (
    edited.length === 0 ||
    !edited.every(entry => TEST_FILE.test(entry)) ||
    kept.some((entry, index) => entry !== order[index])
  )
    throw new Error(
      'node-environment list edit is not only added or removed test files'
    );
  return [
    ...NODE_ENVIRONMENT_LIST_TESTS,
    ...edited.map(entry => `${WEB}${entry}`),
  ];
}

/** @param {string} root @param {string[]} args */
function git(root, args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
}

/**
 * Tests whose import graph reaches a file changed since `base`.
 * @param {string} root
 * @param {string} base
 * @param {NodeJS.ProcessEnv} env
 */
export function importGraphTests(root, base, env) {
  const directory = mkdtempSync(join(tmpdir(), 'jovie-web-lib-tests-'));
  try {
    const listFile = join(directory, 'tests.json');
    const result = spawnSync(
      'pnpm',
      [
        '--filter',
        '@jovie/web',
        'exec',
        'vitest',
        'list',
        '--changed',
        base,
        '--filesOnly',
        `--json=${listFile}`,
      ],
      { cwd: root, env, stdio: 'inherit', timeout: 20 * 60 * 1000 }
    );
    if (result.status !== 0)
      throw new Error(`import graph selection failed (${result.status})`);
    const prefix = `${realpathSync(root)}/`;
    return JSON.parse(readFileSync(listFile, 'utf8')).map(
      (/** @type {{file: string}} */ { file }) => {
        if (!file.startsWith(`${prefix}${WEB}`))
          throw new Error(`import graph selected a file outside web: ${file}`);
        return file.slice(prefix.length);
      }
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * The narrower web test set for a diff that buildAffectedTestPlan marks
 * `webLibNarrowing`.
 * @param {{
 *   root: string,
 *   base: string,
 *   files: readonly string[],
 *   env?: NodeJS.ProcessEnv,
 *   graph?: typeof importGraphTests,
 * }} options
 * @returns {string[]} repo-relative test paths
 */
export function selectWebLibTests({
  root,
  base,
  files,
  env = process.env,
  graph = importGraphTests,
}) {
  const data = files.filter(file => file.startsWith(LIB) && !CODE.test(file));
  if (data.length > 0)
    throw new Error(`lib data file(s) changed: ${data.join(', ')}`);
  // The graph of the new tree has no edge to a file that is gone.
  const deleted = git(root, [
    'diff',
    '--no-renames',
    '--diff-filter=D',
    '--name-only',
    `${base}...HEAD`,
    '--',
    LIB,
  ])
    .split('\n')
    .filter(file => file && !TEST_FILE.test(file));
  if (deleted.length > 0)
    throw new Error(`lib source removed or renamed: ${deleted.join(', ')}`);

  const picked = new Set([
    ...graph(root, base, env),
    ...selectSourceReadTests(files, { root }),
  ]);
  if (picked.size === 0 && files.some(file => file.startsWith(LIB)))
    throw new Error('no test was selected for the lib change');
  if (files.includes(NODE_ENVIRONMENT_LIST)) {
    const mergeBase = git(root, ['merge-base', base, 'HEAD']).trim();
    for (const test of nodeEnvironmentListTests(
      git(root, ['show', `${mergeBase}:${NODE_ENVIRONMENT_LIST}`]),
      readFileSync(join(root, NODE_ENVIRONMENT_LIST), 'utf8')
    ))
      picked.add(test);
  }
  for (const test of unplacedTests(root)) picked.add(test);
  return [...picked].filter(test => existsSync(join(root, test))).sort();
}
