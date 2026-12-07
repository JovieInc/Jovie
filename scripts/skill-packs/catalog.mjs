// Discover upstream skills using Git trees. Unknown or changed uninstalled
// guidance becomes review work on the existing freshness loop, never an install.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inScope, readSkillCatalog, SHA, SOURCE } from './trees.mjs';

export const CATALOG_PATH = 'scripts/skill-packs/catalogs.json';
const DISPOSITIONS = new Set([
  'managed',
  'reference',
  'conditional',
  'excluded',
  'superseded',
]);
const MAX_CHANGES = 100;
const safePath = value =>
  typeof value === 'string' &&
  /^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/.test(value) &&
  !value.split('/').some(part => part === '.' || part === '..');
const cell = value =>
  String(value ?? '')
    .replaceAll('|', '\\|')
    .replace(/[\r\n]/g, ' ');

export function validateCatalogManifest(manifest, packs) {
  if (
    manifest?.version !== 1 ||
    !Array.isArray(manifest.catalogs) ||
    manifest.catalogs.length === 0
  ) {
    throw new Error('expected version 1 and non-empty catalogs');
  }
  const sources = new Set();
  for (const catalog of manifest.catalogs) {
    if (!SOURCE.test(catalog?.source ?? '') || !safePath(catalog.root))
      throw new Error('each catalog needs a GitHub source and a relative root');
    const key = `${catalog.source.toLowerCase()}/${catalog.root}`;
    if (sources.has(key)) throw new Error(`${key}: duplicate catalog`);
    sources.add(key);
    if (catalog.ref !== undefined && !SHA.test(catalog.ref))
      throw new Error(`${catalog.source}: invalid reviewed ref`);
    if (!Array.isArray(catalog.skills) || catalog.skills.length === 0)
      throw new Error(`${catalog.source}: reviewed skills must not be empty`);
    const paths = new Set();
    for (const skill of catalog.skills) {
      if (!safePath(skill?.path) || !skill.path.startsWith(`${catalog.root}/`))
        throw new Error(
          `${catalog.source}: skill path must be inside its root`
        );
      if (paths.has(skill.path))
        throw new Error(`${skill.path}: duplicate skill`);
      paths.add(skill.path);
      if (
        !SHA.test(skill.tree ?? '') ||
        !DISPOSITIONS.has(skill.disposition) ||
        typeof skill.reason !== 'string' ||
        !skill.reason.trim()
      )
        throw new Error(
          `${skill.path}: tree, disposition and reason are required`
        );
      if (skill.disposition === 'managed')
        validateManagedSkill(skill, catalog, packs);
    }
  }
}

function validateManagedSkill(skill, catalog, packs) {
  const pack = packs.find(
    candidate =>
      candidate.name === skill.pack && candidate.source === catalog.source
  );
  if (!pack)
    throw new Error(`${skill.path}: managed skill has no matching pack`);
  if (pack.upstreamPath === skill.path) return;
  const prefix = `${pack.upstreamPath}/`;
  if (
    !skill.path.startsWith(prefix) ||
    !Array.isArray(pack.scope?.include) ||
    !inScope(pack.scope)(`${skill.path.slice(prefix.length)}/SKILL.md`)
  )
    throw new Error(`${skill.path}: managed skill is outside the pack scope`);
  const admitted = catalog.skills
    .filter(
      row =>
        row.disposition === 'managed' &&
        row.pack === pack.name &&
        row.path.startsWith(prefix)
    )
    .map(row => `${row.path.slice(prefix.length)}/`);
  if (
    pack.scope.include.some(
      pattern =>
        typeof pattern !== 'string' ||
        !admitted.some(dir => pattern.startsWith(dir))
    )
  )
    throw new Error(
      `${pack.name}: aggregate scope must name reviewed skill directories`
    );
}

export function compareCatalog(catalog, observed) {
  if (!(observed instanceof Map) || observed.size === 0)
    throw new Error(
      `${catalog.source}: upstream catalog is empty or unreadable`
    );
  for (const [path, tree] of observed) {
    if (
      !safePath(path) ||
      !path.startsWith(`${catalog.root}/`) ||
      !SHA.test(tree)
    )
      throw new Error(`${catalog.source}: invalid upstream skill tree`);
  }
  const reviewed = new Map(catalog.skills.map(skill => [skill.path, skill]));
  const changes = [];
  let managedChanges = 0;
  for (const [path, tree] of observed) {
    const prior = reviewed.get(path);
    if (!prior) changes.push({ path, status: 'new', tree });
    else if (prior.tree !== tree) {
      if (prior.disposition === 'managed') managedChanges += 1;
      else
        changes.push({
          path,
          status: 'changed',
          tree,
          previousTree: prior.tree,
          disposition: prior.disposition,
        });
    }
  }
  for (const prior of catalog.skills) {
    if (!observed.has(prior.path))
      changes.push({
        path: prior.path,
        status: 'removed',
        previousTree: prior.tree,
        disposition: prior.disposition,
      });
  }
  changes.sort((a, b) => a.path.localeCompare(b.path));
  return {
    status: changes.length ? 'review' : 'fresh',
    checked: observed.size,
    managedChanges,
    totalChanges: changes.length,
    changes: changes.slice(0, MAX_CHANGES),
    truncated: changes.length > MAX_CHANGES,
    ...(changes.length
      ? {
          detail:
            'Review the exact upstream diff, then update the catalog disposition and tree pin; do not activate unknown skills.',
        }
      : {}),
  };
}

/** No new scheduler or writes: the incumbent run's attention output owns intake. */
export function runCatalogDiscovery({
  root,
  packs,
  scratch,
  resolveHead,
  readCatalog = readSkillCatalog,
}) {
  const path = resolve(root, CATALOG_PATH);
  if (!existsSync(path)) return [];
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(path, 'utf8'));
    validateCatalogManifest(manifest, packs);
  } catch (error) {
    return [{ source: CATALOG_PATH, status: 'error', detail: error.message }];
  }
  return manifest.catalogs.map(catalog => {
    const record = { source: catalog.source, root: catalog.root };
    try {
      record.head = resolveHead(catalog.source);
      if (!SHA.test(record.head)) throw new Error('invalid upstream HEAD');
      return {
        ...record,
        ...compareCatalog(
          catalog,
          readCatalog(catalog.source, record.head, catalog.root, scratch)
        ),
      };
    } catch (error) {
      return {
        ...record,
        status: 'error',
        detail: error.message.slice(0, 1000),
      };
    }
  });
}

export function summarizeCatalogs(catalogs = []) {
  if (!catalogs.length) return '';
  const lines = [
    '',
    '## Upstream skill discovery',
    '',
    '| Source | Head | Status | Skills | Review changes |',
    '|---|---|---|---|---|',
  ];
  for (const record of catalogs) {
    lines.push(
      `| ${cell(record.source)} | ${record.head?.slice(0, 12) ?? ''} | ${record.status} | ${record.checked ?? ''} | ${record.totalChanges ?? ''} |`
    );
    if (record.detail) lines.push('', cell(record.detail));
    for (const change of record.changes ?? [])
      lines.push(
        `- ${change.status}: ${change.path} (${change.tree ?? change.previousTree})`
      );
    if (record.truncated)
      lines.push(
        `- ${record.totalChanges - MAX_CHANGES} more changes; inspect the exact source/head above.`
      );
  }
  return `${lines.join('\n')}\n`;
}
