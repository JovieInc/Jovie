#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
export const MANIFEST_PATH = '.github/generated/neon-surface.txt';

const SEEDS_DIR = 'apps/web/tests/integration';
const SEED_FILES = ['apps/web/tests/setup.ts', 'apps/web/tests/setup-db.ts'];
const RESOLVE_SUFFIXES = [
  '.ts',
  '.tsx',
  '.mts',
  '.mjs',
  '.js',
  '/index.ts',
  '/index.tsx',
  '',
];
const SPECIFIER_SOURCE = String.raw`(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|vi\.(?:mock|doMock|importActual)\(\s*['"]([^'"]+)['"]`;

function isFile(file) {
  return fs.existsSync(file) && fs.statSync(file).isFile();
}

function compareName(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function listIntegrationTests(dir, readdirSync) {
  if (!fs.existsSync(dir)) return [];
  return [...readdirSync(dir, { withFileTypes: true })]
    .sort((left, right) => compareName(left.name, right.name))
    .flatMap(entry => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return listIntegrationTests(full, readdirSync);
      return /\.test\.tsx?$/.test(entry.name) ? [full] : [];
    });
}

/**
 * Suffix order is the resolution. Directory order must not choose the file:
 * a combined checkout's readdir order is not stable, and the structural
 * assertion failed when that order could change which path was recorded.
 */
function resolveSpecifier(root, specifier, from) {
  const webRoot = path.join(root, 'apps/web');
  let base;
  if (specifier.startsWith('@/')) base = path.join(webRoot, specifier.slice(2));
  else if (specifier.startsWith('.'))
    base = path.resolve(path.dirname(from), specifier);
  else return null;
  for (const suffix of RESOLVE_SUFFIXES) {
    if (isFile(base + suffix)) return base + suffix;
  }
  return null;
}

function relativePath(root, file) {
  return path.relative(root, file).split(path.sep).join('/');
}

/**
 * Every repo file the isolated-database integration suite can execute: the
 * transitive local import closure (including vi.mock targets) of
 * apps/web/tests/integration. A change to any of them must run Database
 * Certification in the merge group.
 *
 * The result is the closure of this tree. It does not read
 * .github/generated/neon-surface.txt. That committed snapshot is a sorted
 * list; merging it drops lines when pull requests combine, which is what
 * failed the combined-head check (JOV-17405).
 */
export function computeNeonSurface(root = DEFAULT_ROOT, io = {}) {
  const readdirSync = io.readdirSync ?? fs.readdirSync;
  const queue = [
    ...listIntegrationTests(path.join(root, SEEDS_DIR), readdirSync),
    ...SEED_FILES.map(file => path.join(root, file)).filter(isFile),
  ].sort();
  const seen = new Set();
  while (queue.length > 0) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = fs.readFileSync(file, 'utf8');
    const specifier = new RegExp(SPECIFIER_SOURCE, 'g');
    for (const match of source.matchAll(specifier)) {
      const imported = match[1] ?? match[2] ?? match[3] ?? match[4];
      const resolved = imported && resolveSpecifier(root, imported, file);
      if (resolved) queue.push(resolved);
    }
    queue.sort();
  }
  return [...seen].map(file => relativePath(root, file)).sort(compareName);
}

export function renderManifest(files) {
  return `${files.join('\n')}\n`;
}

export function changedFilesOnSurface(changedFiles, surface) {
  const listed = new Set(surface);
  return changedFiles.filter(file => listed.has(file));
}

/**
 * The guard: this tree's import closure must include every integration seed.
 * A stale committed snapshot is not a failure. A tree that cannot derive a
 * closure is.
 */
export function assertDerivedSurface(root = DEFAULT_ROOT, io = {}) {
  const seedsDir = path.join(root, SEEDS_DIR);
  if (!fs.existsSync(seedsDir)) {
    throw new Error(
      `${SEEDS_DIR} is missing; cannot derive the integration import surface`
    );
  }
  const files = computeNeonSurface(root, io);
  const readdirSync = io.readdirSync ?? fs.readdirSync;
  const seeds = listIntegrationTests(seedsDir, readdirSync).map(file =>
    relativePath(root, file)
  );
  if (seeds.length === 0) {
    throw new Error(
      `${SEEDS_DIR} has no integration tests; refusing an empty surface`
    );
  }
  const missing = seeds.filter(file => !files.includes(file));
  if (missing.length > 0) {
    throw new Error(
      `derived surface omitted integration seeds: ${missing.join(', ')}`
    );
  }
  return files;
}

function rootFromArgs(argv) {
  const index = argv.indexOf('--root');
  if (index === -1) return DEFAULT_ROOT;
  const root = argv[index + 1];
  if (!root) {
    throw new Error('--root requires a path');
  }
  return path.resolve(root);
}

function changedFilesFromInput(input) {
  return input
    .split('\n')
    .map(file => file.trim())
    .filter(Boolean);
}

function main(argv, env = process.env) {
  const root = rootFromArgs(argv);
  if (argv.includes('--write')) {
    const expected = renderManifest(computeNeonSurface(root));
    fs.mkdirSync(path.dirname(path.join(root, MANIFEST_PATH)), {
      recursive: true,
    });
    fs.writeFileSync(path.join(root, MANIFEST_PATH), expected);
    console.log(
      `Wrote ${MANIFEST_PATH} (${expected.split('\n').length - 1} files). CI does not read this snapshot.`
    );
    return 0;
  }
  if (argv.includes('--print')) {
    process.stdout.write(renderManifest(computeNeonSurface(root)));
    return 0;
  }
  if (argv.includes('--matches-changed')) {
    let surface;
    try {
      surface = assertDerivedSurface(root);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      return 2;
    }
    const input = argv.includes('--stdin')
      ? fs.readFileSync(0, 'utf8')
      : (env.CHANGED_FILES ?? '');
    return changedFilesOnSurface(changedFilesFromInput(input), surface).length >
      0
      ? 0
      : 1;
  }
  try {
    const files = assertDerivedSurface(root);
    console.log(
      `Derived integration import surface from this tree (${files.length} files).`
    );
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
