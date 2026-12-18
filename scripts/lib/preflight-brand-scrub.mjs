/**
 * Brand scrub for `pnpm preflight:changed`. Source Validation (workflows lane)
 * runs scripts/brand-scrub.py from the trusted base over the committed PR
 * diff, so before this check a passing local preflight could still fail CI on
 * a competitor name in a changed doc (PR #29203, canon/RELEASE_LOOP.md).
 *
 * Locally there is no trusted base to defend against, so the repo's
 * working-tree scrubber scans the changed docs, committed or not. Path
 * selection mirrors the workflow step's `case` filter.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const SCRUBBER = 'scripts/brand-scrub.py';
const SKIPPED = /^(?:node_modules|\.cache|drizzle\/migrations)/;
const SCANNED = /\.(?:md|mdx|txt)$|^docs\//;

const quote = value => `'${String(value).replaceAll("'", "'\\''")}'`;

/**
 * Changed paths the CI brand scrub would scan that exist in the working tree.
 * @param {string} cwd
 * @param {readonly {filename: string}[]} files
 */
export function brandScrubPaths(cwd, files) {
  return files
    .map(f => f.filename)
    .filter(
      p => !SKIPPED.test(p) && SCANNED.test(p) && existsSync(join(cwd, p))
    );
}

/**
 * The preflight check for these changed files, or null when none is scanned
 * or the repo has no scrubber.
 * @param {string} cwd
 * @param {readonly {filename: string}[]} files
 */
export function brandScrubCheck(cwd, files) {
  if (!existsSync(join(cwd, SCRUBBER))) return null;
  const paths = brandScrubPaths(cwd, files);
  if (!paths.length) return null;
  return {
    id: 'brand-scrub',
    name: `brand scrub (${paths.length} changed docs, working-tree scrubber)`,
    command: `python3 ${SCRUBBER} -- ${paths.map(quote).join(' ')}`,
  };
}
