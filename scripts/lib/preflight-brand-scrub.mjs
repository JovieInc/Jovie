/**
 * Brand scrub for `pnpm preflight:changed`. Source Validation (workflows lane)
 * runs scripts/brand-scrub.py from the trusted base over the committed PR
 * diff, so before this check a passing local preflight could still fail CI on
 * a competitor name in a changed doc (PR #29203, canon/RELEASE_LOOP.md).
 *
 * Locally there is no trusted base to defend against, so the working-tree
 * scrubber scans the changed docs, committed or not. Path selection mirrors
 * the workflow step's `case` filter.
 */

const SKIPPED = /^(?:node_modules|\.cache|drizzle\/migrations)/;
const SCANNED = /\.(?:md|mdx|txt)$|^docs\//;

const quote = value => `'${String(value).replaceAll("'", "'\\''")}'`;

/**
 * Changed paths the CI brand scrub would scan.
 * @param {readonly {filename: string, status: string}[]} files
 */
export function brandScrubPaths(files) {
  return files
    .filter(f => f.status !== 'removed')
    .map(f => f.filename)
    .filter(p => !SKIPPED.test(p) && SCANNED.test(p));
}

/**
 * The preflight check for these changed files, or null when none is scanned.
 * @param {readonly {filename: string, status: string}[]} files
 */
export function brandScrubCheck(files) {
  const paths = brandScrubPaths(files);
  if (!paths.length) return null;
  return {
    id: 'brand-scrub',
    name: `brand scrub (${paths.length} changed docs, working-tree scrubber)`,
    command: `python3 scripts/brand-scrub.py -- ${paths.map(quote).join(' ')}`,
  };
}
