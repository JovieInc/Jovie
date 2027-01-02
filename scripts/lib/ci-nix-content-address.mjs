import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

/** @param {string} glob */
export function globToRegExp(glob) {
  const escaped = glob
    .split('**')
    .map(part =>
      part
        .split('*')
        .map(piece => piece.replace(/[.+?^${}()|[\]\\]/gu, '\\$&'))
        .join('[^/]*')
    )
    .join('.*');
  return new RegExp(`^${escaped}$`, 'u');
}

/** @param {string} path @param {string} glob */
export function pathMatchesGlob(path, glob) {
  return globToRegExp(glob).test(path);
}

const LS_TREE_MAX_BUFFER = 256 * 1024 * 1024;

/** @param {string} cwd @param {string[]} args */
export function gitOutput(cwd, args, { maxBuffer = LS_TREE_MAX_BUFFER } = {}) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer,
  });
  return result.status === 0 ? result.stdout.trim() : '';
}

/**
 * Content-addressed digest of every tracked blob matching any glob at `ref`.
 * Uses Git blob ids (same identity Nix import-from-git will observe).
 *
 * @param {string} cwd
 * @param {string} ref
 * @param {string[]} globs
 * @returns {{ digest: string, fileCount: number }}
 */
export function digestAtRef(cwd, ref, globs) {
  const resolved =
    gitOutput(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]) ||
    ref;
  const rows = gitOutput(cwd, [
    'ls-tree',
    '-r',
    resolved,
    '--format=%(path)%x00%(objectname)',
  ])
    .split('\n')
    .filter(Boolean);
  const hasher = createHash('sha256');
  let fileCount = 0;
  for (const row of rows) {
    const splitAt = row.indexOf('\0');
    if (splitAt < 0) continue;
    const path = row.slice(0, splitAt);
    const blob = row.slice(splitAt + 1);
    if (!path || !blob) continue;
    if (!globs.some(glob => pathMatchesGlob(path, glob))) continue;
    hasher.update(path);
    hasher.update('\0');
    hasher.update(blob);
    hasher.update('\n');
    fileCount += 1;
  }
  return { digest: hasher.digest('hex'), fileCount };
}
