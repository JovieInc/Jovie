/**
 * Files a script test depends on, derived from its source rather than listed by
 * hand: relative imports (followed through JS modules) and every string literal
 * that names an existing repo file, from the test or its own directory
 * (`readFileSync(new URL('../../apps/web/lib/leads/constants.ts', import.meta.url))`,
 * `join(ROOT, 'apps/web/...')`, `resolve(root, 'DESIGN.md')`,
 * `new URL('./cases.json', import.meta.url)`).
 * A slashless `*.mjs` / `*.js` basename stays with the import walker. Treating
 * that mention as a read pulled unrelated module graphs into the selector.
 *
 * #20922 changed apps/web/lib/leads/constants.ts, a web-lane path, and turned
 * main red: scripts/funnel-judge/rubric.test.mjs reads that file but only runs
 * with the operations lane, which the web-only diff never selected.
 *
 * Selection also follows directories a source names
 * (`const FEATURES = 'apps/web/components/features'`,
 * `join(ROOT, 'apps', 'web', 'components')`): a test that walks or joins into
 * a directory reads files that may not exist on the base yet, so no file
 * literal can name them. #28610 added story files under that directory, PR
 * Source Validation never selected
 * scripts/lib/__tests__/pr-visual-story-capture-registration.test.mjs, and the
 * merge group failed it (2026-12-14). A directory counts only three or more
 * segments below the repo root: `apps/web` would select every contract.
 */

import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, normalize, relative, sep } from 'node:path';

const MODULE = /\.(?:mjs|cjs|js)$/u;
const IMPORT =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)(['"])(\.{1,2}\/[^'"\n]+)\1/gu;
const PATH_LITERAL =
  /(['"`])((?:\.{1,2}\/)*[\w@.-]+(?:\/[\w@.[\]-]+)*\.\w+)\1/gu;
const BARE_MODULE = /^[\w@.-]+\.(?:mjs|cjs|js|ts|mts|tsx|jsx)$/u;
const DIRECTORY_LITERAL =
  /(['"`])((?:\.{1,2}\/)*[\w@.()[\]-]+(?:\/[\w@.()[\]-]+)+)\/?\1/gu;
const PATH_CALL =
  /\b(?:join|resolve)\(((?:[^()'"`]|'[^'\n]*'|"[^"\n]*"|`[^`\n]*`)*)\)/gu;
const CALL_ARG_LITERAL = /^(['"`])([\w@.()[\]/-]+)\1$/u;
const MIN_DIRECTORY_DEPTH = 3;
// Directory keys come only from test files that touch the filesystem. A shared
// module's directory literal is usually a path classifier
// (`file.startsWith('apps/ios/Jovie/')`), not a read, and following it from
// every importer selected ~90 contracts for one Swift edit.
const FS_READ =
  /\bfrom\s+['"](?:node:)?fs(?:\/promises)?['"]|require\(\s*['"](?:node:)?fs['"]|\b(?:readdirSync|existsSync|readFileSync|statSync|globSync)\b/u;

const toRepo = (root, absolute) =>
  relative(root, absolute).split(sep).join('/');

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isDirectory(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Repo-relative directories (no trailing slash) one source file names, at
 * least {@link MIN_DIRECTORY_DEPTH} segments deep. Literal runs of
 * `join(...)` / `resolve(...)` arguments count as one path.
 */
export function directoryDependencies(
  file,
  root,
  source = readFileSync(join(root, file), 'utf8')
) {
  const absolute = join(root, file);
  const here = dirname(absolute);
  const literals = [...source.matchAll(DIRECTORY_LITERAL)].map(m => m[2]);
  for (const match of source.matchAll(PATH_CALL)) {
    const parts = [];
    for (const arg of match[1].split(',').map(part => part.trim())) {
      const literal = CALL_ARG_LITERAL.exec(arg);
      if (literal) parts.push(literal[2]);
      else {
        if (parts.length > 1) literals.push(parts.join('/'));
        parts.length = 0;
      }
    }
    if (parts.length > 1) literals.push(parts.join('/'));
  }
  const found = new Set();
  for (const literal of literals) {
    if (literal.includes('*')) continue;
    for (const candidate of [join(here, literal), join(root, literal)]) {
      const target = normalize(candidate);
      if (!target.startsWith(root + sep) || !isDirectory(target)) continue;
      const repoPath = toRepo(root, target);
      if (repoPath.split('/').includes('node_modules')) break;
      if (repoPath.split('/').length >= MIN_DIRECTORY_DEPTH)
        found.add(repoPath);
      break;
    }
  }
  return found;
}

/** Repo-relative files one source file names directly. */
export function directDependencies(
  file,
  root,
  source = readFileSync(join(root, file), 'utf8')
) {
  const here = dirname(join(root, file));
  const found = relativeImports(file, root, source);
  if (file.endsWith('.test.mjs')) {
    const declaration = join(dirname(file), 'script-contracts.json');
    if (
      isFile(join(root, declaration)) &&
      contractRunner(
        file,
        source,
        JSON.parse(readFileSync(join(root, declaration), 'utf8'))
      )
    )
      found.add(declaration);
  }
  if (
    file === 'scripts/ci-fast-lanes.mjs' &&
    source.includes('DERIVED_SCRIPT_CONTRACTS')
  ) {
    const contracts = discoverScriptContracts(root);
    for (const test of contracts.inputs.keys()) found.add(test);
  }
  for (const match of source.matchAll(PATH_LITERAL)) {
    const literal = match[2];
    if (BARE_MODULE.test(literal)) continue;
    for (const candidate of [join(here, literal), join(root, literal)]) {
      const target = normalize(candidate);
      if (target.startsWith(root + sep) && isFile(target)) {
        found.add(toRepo(root, target));
        break;
      }
    }
  }
  found.delete(file);
  return found;
}

/**
 * The test file plus everything it imports (transitively, through JS) or reads.
 * The file graph belongs to this invocation: callers can edit a checkout
 * between selections, so a process-wide result must not outlive its inputs.
 */
export function testDependencies(testFile, root) {
  return scanTestDependencies(testFile, root, new Map());
}

function scanTestDependencies(testFile, root, directCache) {
  const seen = new Set([testFile]);
  const pending = [testFile];
  while (pending.length > 0) {
    const file = pending.pop();
    if (!MODULE.test(file) || !existsSync(join(root, file))) continue;
    if (!directCache.has(file))
      directCache.set(file, directDependencies(file, root));
    for (const dependency of directCache.get(file)) {
      if (dependency.includes('node_modules/') || seen.has(dependency))
        continue;
      seen.add(dependency);
      pending.push(dependency);
    }
  }
  return seen;
}

/** Tests, in input order, whose dependency set intersects the changed files. */
export function testsAffectedBy(tests, changed, root) {
  const affected = new Set(changed);
  if (affected.size === 0) return [];
  // Build the shared graph once instead of traversing the same transitive
  // closure for every test. Reverse edges also handle cycles without caching
  // an incomplete result. Everything belongs to this selection, so later
  // selections observe edited modules and added or removed dependency files.
  const parents = new Map();
  const visited = new Set();
  const pending = tests.flatMap(test => test.split(' '));
  const testFiles = new Set(pending);
  while (pending.length > 0) {
    const file = pending.pop();
    if (visited.has(file)) continue;
    visited.add(file);
    if (!MODULE.test(file) || !existsSync(join(root, file))) continue;
    const source = readFileSync(join(root, file), 'utf8');
    for (const dependency of directDependencies(file, root, source)) {
      if (dependency.includes('node_modules/')) continue;
      if (!parents.has(dependency)) parents.set(dependency, new Set());
      parents.get(dependency).add(file);
      if (!visited.has(dependency)) pending.push(dependency);
    }
    // Directory reads are keyed with a trailing slash so they never collide
    // with a file path; a changed file seeds every ancestor directory below.
    // Only a disk-reading test file contributes directory keys.
    if (!testFiles.has(file) || !FS_READ.test(source)) continue;
    for (const directory of directoryDependencies(file, root, source)) {
      const key = `${directory}/`;
      if (!parents.has(key)) parents.set(key, new Set());
      parents.get(key).add(file);
    }
  }
  const changedPaths = [...affected];
  for (const path of affected) {
    const segments = path.split('/');
    for (let depth = MIN_DIRECTORY_DEPTH; depth < segments.length; depth += 1)
      changedPaths.push(`${segments.slice(0, depth).join('/')}/`);
  }
  while (changedPaths.length > 0) {
    for (const parent of parents.get(changedPaths.pop()) ?? []) {
      if (affected.has(parent)) continue;
      affected.add(parent);
      changedPaths.push(parent);
    }
  }
  return tests.filter(test => test.split(' ').some(part => affected.has(part)));
}

/** @param {string} file @param {string} root @param {string} source */
function relativeImports(file, root, source) {
  const absolute = join(root, file);
  const here = dirname(absolute);
  const found = new Set();
  for (const match of source.matchAll(IMPORT)) {
    const target = normalize(join(here, match[2]));
    if (isFile(target)) found.add(toRepo(root, target));
  }
  return found;
}

/** @param {string} file @param {string} source @param {string[]} prefixes */
export function contractRunner(file, source, prefixes = []) {
  if (!/^scripts\/(?:[\w.-]+\/)*[\w.-]+\.test\.mjs$/u.test(file)) return;
  if (/(?:^|\/)(?:fixtures|node_modules|\.cache)\//u.test(file)) return;
  if (
    !file.endsWith('.contract.test.mjs') &&
    !prefixes.some(prefix => basename(file).startsWith(prefix))
  )
    return;
  const runner =
    /^\s*import\s+[^;'"]+?\s+from\s*['"](node:test|vitest)['"]/mu.exec(
      source
    )?.[1];
  if (runner === 'node:test') return 'node';
  if (
    runner === 'vitest' &&
    /^scripts\/(?:lib\/__tests__|gate-ladder)\//u.test(file)
  )
    return 'vitest';
}

/** @param {string} root */
export function discoverScriptContracts(root) {
  const contracts = {
    node: /** @type {string[]} */ ([]),
    vitest: /** @type {string[]} */ ([]),
  };
  const inputs = new Map();
  const read = (/** @type {string} */ file) =>
    readFileSync(join(root, file), 'utf8');
  const files = globSync(
    ['scripts/**/*.contract.test.mjs', 'scripts/**/script-contracts.json'],
    {
      cwd: root,
      exclude: ['**/node_modules/**', '**/fixtures/**', '**/.cache/**'],
    }
  );
  const candidates = new Map();
  for (const file of files) {
    if (!file.endsWith('.json')) {
      if (!candidates.has(file)) candidates.set(file, []);
      continue;
    }
    const prefixes = JSON.parse(read(file));
    for (const test of globSync(`${dirname(file)}/*.test.mjs`, { cwd: root })) {
      if (
        prefixes.some((/** @type {string} */ prefix) =>
          basename(test).startsWith(prefix)
        )
      )
        candidates.set(test, prefixes);
    }
  }
  for (const file of [...candidates.keys()].sort()) {
    const source = read(file);
    const runner = contractRunner(file, source, candidates.get(file));
    if (!runner)
      throw new Error(`Unsupported script contract runner or path: ${file}`);
    contracts[runner].push(file);
    const dependencies = relativeImports(file, root, source);
    dependencies.add(file);
    dependencies.add(join(dirname(file), 'script-contracts.json'));
    inputs.set(file, dependencies);
  }
  return { ...contracts, inputs };
}
