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
const SPECIFIER =
  /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|vi\.(?:mock|doMock|importActual)\(\s*['"]([^'"]+)['"]/g;

function isFile(file) {
  return fs.existsSync(file) && fs.statSync(file).isFile();
}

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

function listIntegrationTests(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listIntegrationTests(full);
    return /\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/**
 * Every repo file the isolated-database integration suite can execute: the
 * transitive local import closure (including vi.mock targets) of
 * apps/web/tests/integration. A change to any of them must run Database
 * Certification in the merge group.
 */
export function computeNeonSurface(root = DEFAULT_ROOT) {
  const queue = [
    ...listIntegrationTests(path.join(root, SEEDS_DIR)),
    ...SEED_FILES.map(file => path.join(root, file)).filter(isFile),
  ];
  const seen = new Set();
  while (queue.length > 0) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(SPECIFIER)) {
      const specifier = match[1] ?? match[2] ?? match[3] ?? match[4];
      const resolved = specifier && resolveSpecifier(root, specifier, file);
      if (resolved) queue.push(resolved);
    }
  }
  return [...seen]
    .map(file => path.relative(root, file).split(path.sep).join('/'))
    .sort();
}

export function renderManifest(files) {
  return `${files.join('\n')}\n`;
}

function main(argv) {
  const manifest = path.join(DEFAULT_ROOT, MANIFEST_PATH);
  const expected = renderManifest(computeNeonSurface());
  if (argv.includes('--write')) {
    fs.writeFileSync(manifest, expected);
    console.log(
      `Wrote ${MANIFEST_PATH} (${expected.split('\n').length - 1} files).`
    );
    return 0;
  }
  const actual = isFile(manifest) ? fs.readFileSync(manifest, 'utf8') : '';
  if (actual === expected) return 0;
  console.error(
    `${MANIFEST_PATH} is stale. Run: node scripts/ci-neon-surface.mjs --write`
  );
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
