import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const SKIP_DIRS = new Set([
  'node_modules',
  '.next',
  'dist',
  'coverage',
  'generated',
  'storybook-static',
  '.turbo',
]);

export function posix(path) {
  return path.split('\\').join('/');
}

export function readText(repoRoot, rel) {
  const abs = resolve(repoRoot, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8') : '';
}

function walk(absDir, out, filter) {
  if (!existsSync(absDir)) return;
  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.storybook') continue;
    const next = join(absDir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(next, out, filter);
    } else if (filter(entry.name)) {
      out.push(next);
    }
  }
}

export function listFiles(repoRoot, roots, filter) {
  const out = [];
  for (const root of roots) walk(resolve(repoRoot, root), out, filter);
  return out.map(abs => posix(relative(repoRoot, abs))).sort();
}

export function isExcludedChurnPath(path) {
  return path.split('/').some(part => SKIP_DIRS.has(part));
}
