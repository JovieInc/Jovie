/**
 * Script-contract tests declare their own CI lane, so adding one edits no
 * shared list. The declaration is a comment in the test file's leading
 * comment block (first line, or right after a shebang or biome-ignore line):
 *
 *   // ci-lane: script-contract-node
 *   // ci-lane: script-contract-vitest group=prod-cert-browser
 *
 * Files that name the same group form one catalog entry (one space-joined
 * string), which stays atomic: affected selection runs the whole group when
 * any member is affected, and sharding keeps it on one worker.
 *
 * CI derives the catalogs at runtime from the checkout it judges (the working
 * directory's git toplevel), never from where this module lives: Source
 * Validation loads it from a trusted base archive but reads the candidate's
 * tests. Files come from `git ls-files` (tracked plus untracked, ignoring
 * .gitignore'd paths) with a directory walk when git is unavailable. A file
 * that is not on disk (sparse checkouts) contributes nothing: partial
 * checkouts run what they contain.
 *
 * Nothing fails silently. A misspelt lane, a malformed or misplaced
 * declaration, two declarations in one file, a group split across lanes or a
 * Vitest-lane file outside scripts/ throws, naming the file. A test file with
 * no declaration and no other CI command is an orphan, which the inventory
 * guard (ci-script-test-inventory) fails on.
 */

import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

export const SCRIPT_CONTRACT_NODE_LANE = 'script-contract-node';
export const SCRIPT_CONTRACT_VITEST_LANE = 'script-contract-vitest';
export const CI_LANE_IDS = Object.freeze([
  SCRIPT_CONTRACT_NODE_LANE,
  SCRIPT_CONTRACT_VITEST_LANE,
]);
/** Directories searched for declarations, relative to the repo root. */
export const CI_LANE_ROOTS = Object.freeze([
  'scripts',
  '.github/scripts',
  '.claude/hooks',
]);
export const CI_LANE_TEST_PATTERN = /\.test\.(?:mjs|cjs|js|mts|ts)$/u;
const SKIPPED_DIRS = new Set(['node_modules', 'fixtures', '.cache', '.git']);
const PRAGMA =
  /^\/\/ ci-lane: ([a-z0-9]+(?:-[a-z0-9]+)*)(?: group=([a-z0-9]+(?:-[a-z0-9]+)*))?$/u;
// Anything that looks like an attempt at a declaration must parse exactly.
const ATTEMPT = /^\/\/\s*ci[-_ ]?lane\s*[:=]/iu;
const LEADING_SKIP = /^(?:#!|\/\/ biome-ignore)/u;

/**
 * The lane a test file's source declares, or null when it declares none.
 * @param {string} text file contents
 * @param {string} [file] path, for error messages
 * @returns {{ lane: string, group: string | null } | null}
 */
export function parseCiLaneDeclaration(text, file = '<source>') {
  if (!/ci[-_ ]?lane/iu.test(String(text))) return null;
  const lines = String(text).split('\n');
  let leading = true;
  /** @type {{ lane: string, group: string | null } | null} */
  let found = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].replace(/\r$/u, '');
    if (leading && !line.startsWith('//') && !line.startsWith('#!'))
      leading = false;
    if (!ATTEMPT.test(line)) continue;
    const where = `${file}:${index + 1}`;
    const match = PRAGMA.exec(line);
    if (!match)
      throw new Error(
        `${where}: malformed ci-lane declaration ${JSON.stringify(line)}; write "// ci-lane: <lane>" or "// ci-lane: <lane> group=<key>"`
      );
    if (!leading)
      throw new Error(
        `${where}: the ci-lane declaration must sit in the file's leading comment block (line 1, or after a shebang or biome-ignore line)`
      );
    if (found) throw new Error(`${where}: second ci-lane declaration`);
    if (!CI_LANE_IDS.includes(match[1]))
      throw new Error(
        `${where}: unknown ci-lane "${match[1]}"; known lanes: ${CI_LANE_IDS.join(', ')}`
      );
    found = { lane: match[1], group: match[2] ?? null };
  }
  return found;
}

/**
 * The declaration line for a lane, inserted where parseCiLaneDeclaration
 * looks for it: after a shebang and any leading biome-ignore lines.
 * @param {string} text
 * @param {string} lane
 * @param {string | null} [group]
 */
export function withCiLaneDeclaration(text, lane, group = null) {
  if (!CI_LANE_IDS.includes(lane)) throw new Error(`unknown ci-lane ${lane}`);
  const line = `// ci-lane: ${lane}${group ? ` group=${group}` : ''}`;
  if (!PRAGMA.test(line)) throw new Error(`invalid ci-lane group ${group}`);
  const lines = String(text).split('\n');
  let at = 0;
  while (at < lines.length && LEADING_SKIP.test(lines[at])) at += 1;
  lines.splice(at, 0, line);
  return lines.join('\n');
}

/**
 * The repo root CI is judging: the git toplevel of `cwd`, or `cwd` itself
 * outside a usable git checkout.
 * @param {string} [cwd]
 */
export function ciLaneRepoRoot(cwd = process.cwd()) {
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (top) return top;
  } catch {
    // Not a checkout git will read (archive, fixture, foreign owner): walk.
  }
  return resolve(cwd);
}

/** @param {string} root @returns {string[] | null} */
function gitCandidates(root) {
  try {
    return execFileSync(
      'git',
      [
        'ls-files',
        '-z',
        '--cached',
        '--others',
        '--exclude-standard',
        '--',
        ...CI_LANE_ROOTS,
      ],
      {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 1 << 26,
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    )
      .split('\0')
      .filter(Boolean);
  } catch {
    return null;
  }
}

/** @param {string} root @returns {string[]} */
function walkCandidates(root) {
  /** @type {string[]} */
  const out = [];
  /** @param {string} dir */
  const walk = dir => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (SKIPPED_DIRS.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile())
        out.push(relative(root, full).split(sep).join('/'));
    }
  };
  for (const dir of CI_LANE_ROOTS) walk(join(root, dir));
  return out;
}

/**
 * Test files under the lane roots that exist on disk, sorted.
 * @param {string} root
 * @returns {string[]}
 */
export function listCiLaneCandidates(root) {
  const files = gitCandidates(root) ?? walkCandidates(root);
  return [...new Set(files)]
    .filter(
      file =>
        CI_LANE_TEST_PATTERN.test(file) &&
        !file.split('/').some(part => SKIPPED_DIRS.has(part)) &&
        isRegularFile(join(root, file))
    )
    .sort();
}

/** @param {string} path */
function isRegularFile(path) {
  try {
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * Every lane's catalog: one entry per ungrouped file, one space-joined entry
 * per group (members sorted), entries sorted by their first path.
 * @param {string} root repo root
 * @param {{ files?: readonly string[], read?: (file: string) => string }} [options]
 * @returns {Readonly<Record<string, readonly string[]>>}
 */
export function discoverCiLaneTests(root, options = {}) {
  const files = options.files ?? listCiLaneCandidates(root);
  const read = options.read ?? (file => readFileSync(join(root, file), 'utf8'));
  /** @type {Map<string, { lane: string, files: string[] }>} */
  const entries = new Map();
  /** @type {Map<string, string>} */
  const groupLanes = new Map();
  for (const file of files) {
    const declared = parseCiLaneDeclaration(read(file), file);
    if (!declared) continue;
    const { lane, group } = declared;
    if (lane === SCRIPT_CONTRACT_VITEST_LANE && !file.startsWith('scripts/'))
      throw new Error(
        `${file}: the ${lane} lane runs Vitest with --root scripts; move the test under scripts/ or use ${SCRIPT_CONTRACT_NODE_LANE}`
      );
    if (group) {
      const other = groupLanes.get(group);
      if (other && other !== lane)
        throw new Error(
          `${file}: group=${group} is already used by the ${other} lane`
        );
      groupLanes.set(group, lane);
    }
    const key = group ? `group:${group}` : `file:${file}`;
    const entry = entries.get(key) ?? { lane, files: [] };
    entry.files.push(file);
    entries.set(key, entry);
  }
  /** @type {Record<string, string[]>} */
  const lanes = Object.fromEntries(CI_LANE_IDS.map(id => [id, []]));
  const sorted = [...entries.values()]
    .map(entry => ({ lane: entry.lane, files: [...entry.files].sort() }))
    .sort((a, b) => (a.files[0] < b.files[0] ? -1 : 1));
  for (const entry of sorted) lanes[entry.lane].push(entry.files.join(' '));
  return Object.freeze(
    Object.fromEntries(
      Object.entries(lanes).map(([id, list]) => [id, Object.freeze(list)])
    )
  );
}

/**
 * Fail loudly when a catalog CI is about to run came back empty: a wrong
 * root or an unreadable checkout must not turn into "0 tests, green".
 * @param {Readonly<Record<string, readonly string[]>>} lanes
 * @param {string} root
 */
export function requireCiLaneTests(lanes, root) {
  const empty = CI_LANE_IDS.filter(id => !lanes[id]?.length);
  if (empty.length)
    throw new Error(
      `ci-lane discovery found no tests for ${empty.join(', ')} under ${root}; run CI from the repo checkout (files declare "// ci-lane: <lane>" on their first line)`
    );
}
