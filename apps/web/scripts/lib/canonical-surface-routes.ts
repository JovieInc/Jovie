import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

/**
 * A canonical surface claims that a live route renders a component. The
 * screenshot catalog and investor exports trust that claim, so it is checked
 * against the import graph: the component must be reachable from the route's
 * own page (or the layout the surface names), not merely exist on disk.
 */
export interface CanonicalSurfaceRouteClaim {
  readonly id: string;
  readonly routeOwner: string;
  readonly sourceComponent: string;
}

const EXTENSIONS = ['', '.tsx', '.ts', '.jsx', '.js', '.mjs'] as const;
const INDEX_FILES = ['index.tsx', 'index.ts', 'index.js'] as const;

/** tsconfig `paths` for apps/web, most specific first. */
const ALIASES: readonly (readonly [string, readonly string[]])[] = [
  ['@/components/', ['components/']],
  ['@/atoms/', ['components/atoms/']],
  ['@/molecules/', ['components/molecules/']],
  ['@/organisms/', ['components/organisms/']],
  ['@/features/', ['components/features/']],
  ['@/app/', ['app/', 'app/app/']],
  ['@/lib/', ['lib/']],
  ['@/types/', ['types/']],
  ['@/', ['']],
];

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile();
}

function resolveFile(base: string): string | null {
  for (const extension of EXTENSIONS) {
    if (isFile(`${base}${extension}`)) return `${base}${extension}`;
  }
  for (const index of INDEX_FILES) {
    if (isFile(join(base, index))) return join(base, index);
  }
  return null;
}

function resolveSpecifier(
  webRoot: string,
  fromFile: string,
  specifier: string
): string | null {
  if (specifier.startsWith('.')) {
    return resolveFile(resolve(dirname(fromFile), specifier));
  }
  for (const [prefix, targets] of ALIASES) {
    if (!specifier.startsWith(prefix)) continue;
    const rest = specifier.slice(prefix.length);
    for (const target of targets) {
      const found = resolveFile(join(webRoot, target, rest));
      if (found) return found;
    }
    return null;
  }
  return null;
}

// Value imports, re-exports and dynamic imports. `import type` and
// `export type` carry no rendered code, so they are not edges.
const IMPORT_PATTERN =
  /\b(?:import|export)\s+(?!type\b)[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s+['"]([^'"]+)['"]/gm;

export function importSpecifiers(source: string): string[] {
  const specifiers: string[] = [];
  for (const match of source.matchAll(IMPORT_PATTERN)) {
    const specifier = match[1] ?? match[2] ?? match[3];
    if (specifier) specifiers.push(specifier);
  }
  return specifiers;
}

/** Every first-party file reachable from the entries through value imports. */
export function reachableFiles(
  webRoot: string,
  entries: readonly string[]
): Set<string> {
  const seen = new Set<string>();
  const queue = [...entries];
  while (queue.length > 0) {
    const file = queue.pop();
    if (file === undefined) break;
    if (seen.has(file)) continue;
    seen.add(file);
    let source: string;
    try {
      source = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const specifier of importSpecifiers(source)) {
      const target = resolveSpecifier(webRoot, file, specifier);
      if (target && !seen.has(target)) queue.push(target);
    }
  }
  return seen;
}

/** `app/x/page.tsx -> Name` or `features/x/Name` to a file under apps/web. */
export function resolveSurfaceFile(
  webRoot: string,
  spec: string
): string | null {
  const path = spec.split('->')[0]?.trim() ?? '';
  if (!path) return null;
  const bases = path.startsWith('app/')
    ? [join(webRoot, path)]
    : [join(webRoot, 'components', path), join(webRoot, path)];
  for (const base of bases) {
    const found = resolveFile(base);
    if (found) return found;
  }
  return null;
}

/**
 * The files a route renders from: the owner file the surface names and the
 * page.tsx beside it (a layout owner still renders its page).
 */
function routeEntries(ownerFile: string): string[] {
  const page = resolveFile(join(dirname(ownerFile), 'page'));
  return page && page !== ownerFile ? [ownerFile, page] : [ownerFile];
}

/** Violations for surfaces whose live route does not render their component. */
export function findUnrenderedCanonicalSurfaces(
  webRoot: string,
  surfaces: readonly CanonicalSurfaceRouteClaim[]
): string[] {
  const violations: string[] = [];
  for (const surface of surfaces) {
    const ownerFile = resolveSurfaceFile(webRoot, surface.routeOwner);
    const sourceFile = resolveSurfaceFile(webRoot, surface.sourceComponent);
    if (!ownerFile) {
      violations.push(
        `${surface.id}: routeOwner ${surface.routeOwner} does not resolve to a file`
      );
      continue;
    }
    if (!sourceFile) {
      violations.push(
        `${surface.id}: sourceComponent ${surface.sourceComponent} does not resolve to a file`
      );
      continue;
    }
    if (!reachableFiles(webRoot, routeEntries(ownerFile)).has(sourceFile)) {
      violations.push(
        `${surface.id}: ${relative(webRoot, sourceFile)} is not rendered by ${relative(webRoot, ownerFile)} (no import path from the route to the component)`
      );
    }
  }
  return violations;
}
