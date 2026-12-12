/**
 * Derive the authoritative Pen registered identities from the exact current
 * code registry (JOV-4969 review correction).
 *
 * The canonical Pen document is not the source of the denominator. The exact
 * current code registry — `apps/web/data/marketing/componentRegistry.ts` —
 * is. Registered identities are derived by importing the registry with tsx
 * (already a repo devDependency) and projecting every entry id. The registered
 * product gallery brings this to 38 identities (8 shells + 18 sections + 12
 * recipes); stale Pen-only roots such as `shell.marketingfootercta`,
 * `shell.marketingfinalcta`, or the `shell.marketingcontainer.prose` variant
 * root are not code-registry identities and must never be encoded as
 * expected rows.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';

export const UI_PUBLIC_INDEX_PATH = 'packages/ui/index.ts';

export const CODE_REGISTRY_PATH =
  'apps/web/data/marketing/componentRegistry.ts';

const DERIVATION_SNIPPET = `
import { MARKETING_COMPONENT_REGISTRY } from './${CODE_REGISTRY_PATH}';
const ids = MARKETING_COMPONENT_REGISTRY.map(entry => entry.id).sort();
const byKind = { shell: 0, section: 0, recipe: 0 };
for (const entry of MARKETING_COMPONENT_REGISTRY) byKind[entry.kind] += 1;
process.stdout.write(JSON.stringify({ ids, byKind, total: ids.length }));
`;

/**
 * Synchronously derive registered identities from the exact current code.
 * Throws when the registry cannot be imported or the projection is
 * malformed — the audit must fail closed, never fall back to a Pen-claimed
 * denominator.
 */
export function deriveCodeRegisteredIdentities({ cwd = process.cwd() } = {}) {
  let stdout;
  try {
    stdout = execFileSync('pnpm', ['exec', 'tsx', '-e', DERIVATION_SNIPPET], {
      cwd,
      encoding: 'utf8',
      // The registry's copy modules use the web app's `@/` alias. The env
      // form is used because `tsx --tsconfig` silently drops `-e` output.
      env: { ...process.env, TSX_TSCONFIG_PATH: 'apps/web/tsconfig.json' },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 120_000,
    });
  } catch (error) {
    throw new Error(
      `Cannot derive registered identities from ${CODE_REGISTRY_PATH}: ` +
        (error instanceof Error ? error.message : String(error))
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(stdout.trim().split('\n').pop());
  } catch {
    throw new Error(
      `Code registry derivation returned non-JSON output: ${stdout.slice(0, 200)}`
    );
  }
  const { ids, byKind, total } = parsed ?? {};
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.some(id => typeof id !== 'string' || id.length === 0) ||
    new Set(ids).size !== ids.length ||
    typeof total !== 'number' ||
    total !== ids.length
  ) {
    throw new Error(
      `Code registry derivation returned a malformed projection from ${CODE_REGISTRY_PATH}`
    );
  }
  return { ids, byKind, total };
}

export function hasPublicExports(repoRoot, component) {
  const { component: componentExport, props } = component.publicExports ?? {};
  if (
    typeof componentExport !== 'string' ||
    typeof props !== 'string' ||
    !existsSync(resolve(repoRoot, UI_PUBLIC_INDEX_PATH))
  ) {
    return false;
  }

  const owner = component.source.replace(/\.tsx?$/, '');
  const valueExports = new Set();
  const typeExports = new Set();
  const index = readFileSync(resolve(repoRoot, UI_PUBLIC_INDEX_PATH), 'utf8');
  for (const [, typeOnly, names, target] of index.matchAll(
    /^export\s+(type\s+)?\{([^}]+)\}\s+from\s+['"](\.\/[^'"]+)['"]/gm
  )) {
    if (posix.join('packages/ui', target) !== owner) continue;
    for (const namedExport of names.split(',')) {
      const [name, alias] = namedExport
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/);
      const exports =
        typeOnly || /^\s*type\s+/.test(namedExport)
          ? typeExports
          : valueExports;
      if (name === (alias ?? name)) exports.add(name);
    }
  }
  return valueExports.has(componentExport) && typeExports.has(props);
}
