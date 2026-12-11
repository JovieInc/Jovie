/**
 * Messages a stale client bundle produces after a new deployment replaces the
 * chunks or server actions it was built against. Retrying with the same bundle
 * fails again; only a full reload loads the current deployment.
 *
 * Turbopack (production builds) reports `Failed to load chunk <url>`, webpack
 * reports `Loading chunk <id> failed` / `ChunkLoadError`, and browsers report
 * failed dynamic imports in their own words.
 */
export const CHUNK_LOAD_ERROR_PATTERNS = [
  'loading chunk',
  'failed to load chunk',
  'chunkloaderror',
  'loading css chunk',
  "couldn't find required dependency",
  'failed to fetch dynamically imported module',
  'importing a module script failed',
] as const;

const STALE_SERVER_ACTION_PATTERNS = [
  'was not found on the server',
  'failed to find server action',
] as const;

/**
 * True when a render error came from deployment skew: a chunk the current
 * deployment no longer serves, or a server action it no longer has.
 */
export function isDeploymentSkewError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;

  const name = error.name.toLowerCase();
  const type = error.constructor?.name?.toLowerCase() ?? '';
  const message = error.message.toLowerCase();

  if (
    name === 'chunkloaderror' ||
    type === 'unrecognizedactionerror' ||
    name === 'unrecognizedactionerror'
  ) {
    return true;
  }

  return (
    CHUNK_LOAD_ERROR_PATTERNS.some(pattern => message.includes(pattern)) ||
    STALE_SERVER_ACTION_PATTERNS.some(pattern => message.includes(pattern))
  );
}
