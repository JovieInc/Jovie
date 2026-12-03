import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const EXPORT_FROM_PATTERN =
  /export\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]\s*;/g;

/** Subpaths of packages/ui/index.ts that back shared UI primitives in the manifest. */
export const UI_BARREL_MODULE_PREFIXES = [
  './atoms/',
  './confirm-dialog',
  './updating-screen',
];

function isUiBarrelComponentExport(name) {
  if (!/^[A-Z]/.test(name)) return false;
  if (/^[A-Z][A-Z0-9_]+$/.test(name)) return false;
  if (name.endsWith('Props')) return false;
  return true;
}

function modulePathToRepoFile(modulePath, packageRoot, repoRoot) {
  const normalized = modulePath.replace(/^\.\//, '');
  const tsx = path.join(packageRoot, `${normalized}.tsx`);
  const ts = path.join(packageRoot, `${normalized}.ts`);
  if (existsSync(tsx)) {
    return path.relative(repoRoot, tsx).replace(/\\/g, '/');
  }
  if (existsSync(ts)) {
    return path.relative(repoRoot, ts).replace(/\\/g, '/');
  }
  return `packages/ui/${normalized}.tsx`;
}

/**
 * Parse value exports re-exported from packages/ui/index.ts (not filename stems).
 * @param {{ repoRoot: string, indexPath?: string, packageRoot?: string }} options
 */
export function listUiBarrelComponents(options) {
  const {
    repoRoot,
    indexPath,
    packageRoot = path.join(repoRoot, 'packages/ui'),
  } = options;
  const resolvedIndex =
    indexPath ?? path.join(repoRoot, 'packages/ui/index.ts');
  if (!existsSync(resolvedIndex)) {
    return [];
  }

  const source = readFileSync(resolvedIndex, 'utf8');
  const components = [];
  const seen = new Set();

  for (const match of source.matchAll(EXPORT_FROM_PATTERN)) {
    const exportList = match[1];
    const modulePath = match[2];
    if (
      !UI_BARREL_MODULE_PREFIXES.some(prefix => modulePath.startsWith(prefix))
    ) {
      continue;
    }

    const file = modulePathToRepoFile(modulePath, packageRoot, repoRoot);
    for (const segment of exportList.split(',')) {
      const trimmed = segment.trim();
      if (!trimmed || trimmed.startsWith('type ')) continue;
      const name = trimmed.replace(/^type\s+/, '').trim();
      if (!isUiBarrelComponentExport(name)) continue;
      const key = `${name}\0${file}`;
      if (seen.has(key)) continue;
      seen.add(key);
      components.push({
        file,
        importFrom: '@jovie/ui',
        name,
      });
    }
  }

  return components.sort((a, b) =>
    a.name === b.name
      ? a.file.localeCompare(b.file)
      : a.name.localeCompare(b.name)
  );
}

/** @deprecated Use listUiBarrelComponents — kept as alias for tests. */
export function listUiAtomComponents(/** @type {string} */ repoRoot) {
  return listUiBarrelComponents({ repoRoot });
}
