import {
  PUBLIC_HOME_CAPTURE_ROUTE,
  routeChangedFiles,
} from '../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { spawnSync } from './child-process.mjs';
import { parseSourceGuardBase } from './ci-source-guard-shard.mjs';
import {
  HOMEPAGE_PACK_ARGS,
  HOMEPAGE_PACK_REMEDIATION,
  isHomepageRenderingSource,
  readReferencePackEntry,
} from './pr-reference-pack-body.mjs';

/**
 * @param {string[]} files
 * @param {string} body
 * @returns {{ required: false } | { required: true, error: string } | { required: true, id: string }}
 */
export function referencePackRequirement(files, body) {
  const routes = routeChangedFiles(
    files.filter(isHomepageRenderingSource)
  ).routes;
  if (!routes.includes(PUBLIC_HOME_CAPTURE_ROUTE)) return { required: false };

  const id = readReferencePackEntry(body);
  if (!id) return { required: true, error: HOMEPAGE_PACK_REMEDIATION };

  return { required: true, id };
}

/** @param {string} expectedId @param {string} output */
export function verifyReferencePack(expectedId, output) {
  try {
    if (JSON.parse(output)?.packId === expectedId) return null;
  } catch {
    return `reference-pack: builder returned invalid JSON. Please regenerate the pack with pnpm design:ref-pack ${HOMEPAGE_PACK_ARGS.join(' ')} --json.`;
  }
  return `reference-pack: homepage pack ID is stale. Please regenerate the pack with pnpm design:ref-pack ${HOMEPAGE_PACK_ARGS.join(' ')} --json.`;
}

/**
 * PR metadata is checked in Source Validation even when it reuses source proof.
 * The caller supplies the comparison commit resolved before browser setup.
 * Read both sides of renames so moving a rendering file still requires its pack.
 * @param {string} body @param {string} base @param {string} [cwd]
 */
export function runReferencePackGuard(body, base, cwd = process.cwd()) {
  const immutableBase = parseSourceGuardBase(base);
  if (!immutableBase) {
    return { code: 1, output: 'reference-pack: invalid PR base SHA\n' };
  }
  const diff = spawnSync(
    'git',
    ['diff', '--no-renames', '--name-only', '-z', immutableBase, 'HEAD', '--'],
    { cwd, encoding: 'utf8' }
  );
  if (diff.status !== 0) {
    return {
      code: 1,
      output: `reference-pack: unable to read PR diff\n${diff.error ?? diff.stderr}`,
    };
  }

  const pack = referencePackRequirement(
    diff.stdout.split('\0').filter(Boolean),
    body
  );
  if (!pack.required) {
    return { code: 0, output: 'Reference pack skipped (no homepage change)\n' };
  }
  if ('error' in pack) return { code: 1, output: `${pack.error}\n` };

  const regenerated = spawnSync(
    'pnpm',
    ['--silent', 'design:ref-pack', ...HOMEPAGE_PACK_ARGS, '--json'],
    { cwd, encoding: 'utf8' }
  );
  if (regenerated.status !== 0) {
    return {
      code: 1,
      output: `reference-pack: unable to regenerate the homepage pack\n${regenerated.error ?? regenerated.stderr}`,
    };
  }

  const error = verifyReferencePack(pack.id, regenerated.stdout);
  return error
    ? { code: 1, output: `${error}\n` }
    : { code: 0, output: 'Reference pack verified for homepage\n' };
}
