import { readdirSync, readFileSync } from 'node:fs';

// One JSON file per capture surface and one per non-rendering area, so PRs
// that add different surfaces never edit the same lines. Add a surface by
// adding pr-visual-surfaces/<surface>.json; list a server-only path in the
// pr-visual-non-rendering/<area>.json for its directory. Both directories are
// validated here at import, so a malformed or overlapping entry fails every
// routing test instead of silently changing which screenshots a PR needs.

const SURFACE_KEYS = new Set(['why', 'routes', 'files']);
const NON_RENDERING_KEYS = new Set(['why', 'files', 'notes']);

function readEntries(base, dir, allowedKeys) {
  const url = new URL(`./${dir}/`, base);
  return readdirSync(url)
    .filter(name => name.endsWith('.json'))
    .sort((a, b) => a.localeCompare(b))
    .map(name => {
      const where = `${dir}/${name}`;
      const entry = JSON.parse(readFileSync(new URL(name, url), 'utf8'));
      for (const key of Object.keys(entry)) {
        if (!allowedKeys.has(key))
          throw new Error(`${where}: unknown key "${key}"`);
      }
      if (typeof entry.why !== 'string' || entry.why.trim() === '')
        throw new Error(`${where}: "why" must say what the entry covers`);
      if (
        !Array.isArray(entry.files) ||
        entry.files.length === 0 ||
        entry.files.some(file => typeof file !== 'string' || file === '')
      )
        throw new Error(`${where}: "files" must list repository paths`);
      return { where, ...entry };
    });
}

/**
 * @param {URL} [base] directory holding both registries (tests pass a copy)
 * @returns {{ nonRendering: Set<string>, exactRoutes: Map<string, string[]> }}
 */
export function loadSurfaceRegistry(base = new URL('./', import.meta.url)) {
  const nonRendering = new Map();
  for (const entry of readEntries(
    base,
    'pr-visual-non-rendering',
    NON_RENDERING_KEYS
  )) {
    for (const file of entry.files) {
      if (nonRendering.has(file))
        throw new Error(
          `${entry.where}: ${file} is already in ${nonRendering.get(file)}`
        );
      nonRendering.set(file, entry.where);
    }
    for (const file of Object.keys(entry.notes ?? {})) {
      if (!entry.files.includes(file))
        throw new Error(`${entry.where}: note for unlisted file ${file}`);
    }
  }
  const exactRoutes = new Map();
  const owner = new Map();
  for (const entry of readEntries(base, 'pr-visual-surfaces', SURFACE_KEYS)) {
    if (
      !Array.isArray(entry.routes) ||
      entry.routes.length === 0 ||
      entry.routes.some(
        route => typeof route !== 'string' || !route.startsWith('/')
      )
    )
      throw new Error(`${entry.where}: "routes" must list capture routes`);
    for (const file of entry.files) {
      if (owner.has(file))
        throw new Error(
          `${entry.where}: ${file} is already in ${owner.get(file)}`
        );
      if (nonRendering.has(file))
        throw new Error(
          `${entry.where}: ${file} is also non-rendering in ${nonRendering.get(file)}`
        );
      owner.set(file, entry.where);
      exactRoutes.set(file, [...entry.routes]);
    }
  }
  return { nonRendering: new Set(nonRendering.keys()), exactRoutes };
}
