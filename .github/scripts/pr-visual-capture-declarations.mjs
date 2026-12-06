// Visual capture declarations live next to the files they describe, in a
// visual-capture.json in the same directory. Each key is a file name in that
// directory and each value says how a change to it is proven on screen:
//
//   { "routes": ["/app/tasks"], "why": "Renders on the Tasks page." }
//   { "none": "Returns data only; its own source checks apply." }
//
// An entry with routes may add "requiredState" when the route cannot yet
// show the state the file changes; routing then keeps an explicit
// missing-state failure. The registry is built here at runtime from the
// checkout being judged, so adding a surface edits no shared list.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DECLARATION_FILE = 'visual-capture.json';
const ENTRY_KEYS = new Set(['routes', 'none', 'why', 'requiredState']);
const SKIP_DIRS = new Set(['node_modules', '.git', '.next', '.turbo']);

function repoRoot(start) {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: start,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return join(start, '..', '..');
  }
}

function walk(root, dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(root, join(dir, entry.name), out);
    } else if (entry.name === DECLARATION_FILE) {
      out.push(relative(root, join(dir, entry.name)).split(sep).join('/'));
    }
  }
  return out;
}

/** Repo-relative paths of every declaration file in the checkout. */
export function findDeclarationFiles(root) {
  try {
    const listed = execFileSync(
      'git',
      [
        'ls-files',
        '-z',
        '--cached',
        '--others',
        '--exclude-standard',
        '--',
        `:(glob)**/${DECLARATION_FILE}`,
      ],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    )
      .split('\0')
      .filter(Boolean);
    if (listed.length) return listed.sort();
  } catch {
    // Not a git checkout (or git is missing): fall back to the tree.
  }
  return walk(root, root, []).sort();
}

function fail(path, message) {
  throw new Error(`${path}: ${message}`);
}

function readEntry(path, name, entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry))
    fail(path, `"${name}" must be an object`);
  for (const key of Object.keys(entry))
    if (!ENTRY_KEYS.has(key)) fail(path, `"${name}" has unknown key "${key}"`);
  if (name.includes('/') || name === '' || name === DECLARATION_FILE)
    fail(path, `"${name}" must be a file name in this directory`);
  const hasRoutes = 'routes' in entry;
  if (hasRoutes === 'none' in entry)
    fail(path, `"${name}" needs exactly one of "routes" or "none"`);
  if (hasRoutes) {
    const { routes, why, requiredState } = entry;
    if (!Array.isArray(routes) || routes.length === 0)
      fail(path, `"${name}" routes must be a non-empty list`);
    for (const route of routes)
      if (typeof route !== 'string' || !route.startsWith('/'))
        fail(
          path,
          `"${name}" route ${JSON.stringify(route)} must start with /`
        );
    if (new Set(routes).size !== routes.length)
      fail(path, `"${name}" repeats a route`);
    if (typeof why !== 'string' || !why.trim())
      fail(path, `"${name}" needs a "why"`);
    if (
      requiredState !== undefined &&
      (typeof requiredState !== 'string' || !requiredState.trim())
    )
      fail(path, `"${name}" requiredState must be a non-empty string`);
    return { routes: [...routes], requiredState };
  }
  if ('why' in entry || 'requiredState' in entry)
    fail(path, `"${name}" with "none" takes no other key`);
  if (typeof entry.none !== 'string' || !entry.none.trim())
    fail(path, `"${name}" "none" must say why it renders nothing`);
  return null;
}

/**
 * Build the capture registry from every declaration in the checkout.
 * Throws on any malformed declaration, and when none are found, so a
 * checkout without them can never route as if nothing were declared.
 */
export function loadCaptureDeclarations(
  root = repoRoot(dirname(fileURLToPath(import.meta.url)))
) {
  const files = findDeclarationFiles(root);
  /** @type {Map<string, {routes: string[], requiredState?: string}>} */
  const routes = new Map();
  /** @type {Set<string>} */
  const nonRendering = new Set();
  /** @type {Map<string, string>} */
  const declaredIn = new Map();
  for (const path of files) {
    let doc;
    try {
      doc = JSON.parse(readFileSync(join(root, path), 'utf8'));
    } catch (error) {
      fail(path, `is not valid JSON (${error.message})`);
    }
    if (!doc || typeof doc !== 'object' || Array.isArray(doc))
      fail(path, 'must be an object of file name to entry');
    const dir = path.slice(0, -DECLARATION_FILE.length - 1);
    for (const [name, entry] of Object.entries(doc)) {
      const file = dir ? `${dir}/${name}` : name;
      const parsed = readEntry(path, name, entry);
      declaredIn.set(file, path);
      if (parsed) routes.set(file, parsed);
      else nonRendering.add(file);
    }
  }
  if (declaredIn.size === 0)
    throw new Error(
      `No ${DECLARATION_FILE} declarations found under ${root}; refusing to route without them.`
    );
  return { routes, nonRendering, declaredIn, files };
}
