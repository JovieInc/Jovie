// Agent-maintained feature map: schema, path matching, gap counts, PR check.
// @queue-drift-baseline {"baseline":"scripts/feature-map/gaps-baseline.json","semantic":"shrink-only","id":"feature-map-gaps","check":"node scripts/feature-map/check.mjs","tighten":"node scripts/feature-map/check.mjs --tighten"}

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { compareToBaseline } from '../lib/shrink-only-baseline.mjs';

export const MAP_PATH = 'docs/agent-context/feature-map.json';
export const BASELINE_PATH = 'scripts/feature-map/gaps-baseline.json';
export const SCHEMA = 'jovie-feature-map/v1';
export const PRODUCT_ROOTS = Object.freeze([
  'apps/web/app/',
  'apps/web/components/',
  'apps/web/lib/',
  'apps/web/tests/',
]);

const SKIP_DIR = new Set(['node_modules', '.next', 'dist', 'coverage']);

export function isProductPath(path) {
  return PRODUCT_ROOTS.some(
    root => path === root.slice(0, -1) || path.startsWith(root)
  );
}

export function gapKey(path) {
  const parts = path.split('/');
  if (parts[0] === 'apps' && parts[1] === 'web' && parts[2] === 'app') {
    return parts.slice(0, 4).join('/');
  }
  return parts.slice(0, 3).join('/');
}

export function featureMatches(feature, path) {
  if ((feature.files ?? []).includes(path)) return true;
  if ((feature.tests ?? []).includes(path)) return true;
  return (feature.prefixes ?? []).some(prefix => {
    const trimmed = prefix.endsWith('/') ? prefix : `${prefix}/`;
    return path === prefix.replace(/\/$/, '') || path.startsWith(trimmed);
  });
}

export function featuresForPath(map, path) {
  return (map.features ?? []).filter(feature => featureMatches(feature, path));
}

/**
 * @param {{ schema?: string, features?: Array<Record<string, any>> } | null | undefined} map
 * @param {{ root?: string, exists?: (path: string) => boolean }} [options]
 */
export function validateMap(map, { root, exists = existsSync } = {}) {
  const errors = [];
  if (!map || typeof map !== 'object') return ['feature map must be an object'];
  if (map.schema !== SCHEMA) errors.push(`schema must be ${SCHEMA}`);
  if (!Array.isArray(map.features) || map.features.length === 0) {
    errors.push('features must be a non-empty array');
    return errors;
  }
  const ids = new Set();
  for (const feature of map.features) {
    if (!feature?.id || typeof feature.id !== 'string') {
      errors.push('feature missing id');
      continue;
    }
    if (ids.has(feature.id)) errors.push(`duplicate feature id ${feature.id}`);
    ids.add(feature.id);
    if (!feature.owner) errors.push(`${feature.id}: owner required`);
    if (
      !Array.isArray(feature.routes) &&
      !Array.isArray(feature.routePrefixes)
    ) {
      errors.push(`${feature.id}: routes or routePrefixes required`);
    }
    if (!Array.isArray(feature.prefixes) && !Array.isArray(feature.files)) {
      errors.push(`${feature.id}: prefixes or files required`);
    }
    if (!Array.isArray(feature.tests))
      errors.push(`${feature.id}: tests must be an array`);
    for (const path of [...(feature.files ?? []), ...(feature.tests ?? [])]) {
      if (root && !exists(join(root, path))) {
        errors.push(`${feature.id}: listed path missing: ${path}`);
      }
    }
  }
  return errors;
}

export function walkProductFiles(root) {
  const out = [];
  const walk = dir => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIR.has(entry.name)) continue;
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile())
        out.push(relative(root, abs).split('\\').join('/'));
    }
  };
  for (const productRoot of PRODUCT_ROOTS) walk(join(root, productRoot));
  return out.sort();
}

export function measureGaps(map, files) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const file of files) {
    if (!isProductPath(file)) continue;
    if (featuresForPath(map, file).length > 0) continue;
    const key = gapKey(file);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function git(root, args, { allowFail = false } = {}) {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (error) {
    if (allowFail) return null;
    throw error;
  }
}

export function resolveBase(root, requested) {
  const candidates = [
    requested,
    process.env.FEATURE_MAP_BASE,
    process.env.GITHUB_BASE_SHA,
    process.env.GITHUB_BASE_REF
      ? `origin/${process.env.GITHUB_BASE_REF}`
      : null,
    'origin/main',
  ].filter(Boolean);
  for (const ref of candidates) {
    if (
      git(root, ['rev-parse', '--verify', `${ref}^{commit}`], {
        allowFail: true,
      })
    ) {
      return ref;
    }
  }
  return null;
}

export function changedFiles(root, base) {
  const names = new Set();
  const diff = git(root, ['diff', '--name-only', base], { allowFail: true });
  if (diff) for (const line of diff.split('\n')) if (line) names.add(line);
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard'], {
    allowFail: true,
  });
  if (untracked)
    for (const line of untracked.split('\n')) if (line) names.add(line);
  return [...names].sort();
}

export function readBaseJson(root, base, path) {
  const text = git(root, ['show', `${base}:${path}`], { allowFail: true });
  if (text == null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function stable(value) {
  return JSON.stringify(value);
}

export function evaluateFeatureMap({
  root,
  map,
  baseline,
  files,
  changed,
  baseMap,
  bootstrap = false,
}) {
  const errors = validateMap(map, { root });
  const gaps = measureGaps(map, files);
  const { growth, shrink } = compareToBaseline(gaps, baseline ?? {});
  for (const item of growth) {
    errors.push(
      `unmapped product gap grew at ${item.path.join('/')}: ${item.baseline} -> ${item.count}. Map the files or keep the shrink-only baseline.`
    );
  }

  if (!bootstrap && baseMap) {
    const baseById = new Map(
      (baseMap.features ?? []).map(feature => [feature.id, feature])
    );
    const headById = new Map(
      (map.features ?? []).map(feature => [feature.id, feature])
    );
    const touched = new Set();
    for (const path of changed) {
      if (path === MAP_PATH || path === BASELINE_PATH) continue;
      for (const feature of featuresForPath(baseMap, path).concat(
        featuresForPath(map, path)
      )) {
        touched.add(feature.id);
      }
    }
    for (const id of [...touched].sort()) {
      const before = baseById.get(id);
      const after = headById.get(id);
      if (!after) {
        errors.push(`feature ${id} was removed while its files changed`);
        continue;
      }
      if (before && stable(before) === stable(after)) {
        errors.push(
          `PR changes feature ${id} without updating its feature-map entry (${MAP_PATH})`
        );
      }
    }
  }

  return { ok: errors.length === 0, errors, gaps, growth, shrink };
}

export function fileExists(root, path) {
  try {
    return statSync(join(root, path)).isFile();
  } catch {
    return false;
  }
}
