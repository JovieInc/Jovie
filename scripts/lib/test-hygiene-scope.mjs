// PR Aff scopes test-hygiene to changed test files vs the trusted base.
// Full-tree scans stay on merge_group / main / tighten (Tim: JOV-16231).
import { execFileSync } from 'node:child_process';
import { isScannedTestFile } from './test-hygiene.mjs';

/** Same extensions git ls-files uses via TEST_FILE_GLOBS (name filter for diffs). */
const TEST_FILE_NAME = /\.(?:test|spec)\.(?:ts|tsx|mjs|js)$/u;

/** Rule/baseline edits force a full-tree PR scan; CLI/scope wiring stays changed-only. */
export const HYGIENE_TOOLING =
  /^(?:scripts\/lib\/test-hygiene(?:-landmines)?\.mjs|scripts\/test-quality\/test-hygiene)/u;

/**
 * @param {string} repoRoot
 * @param {string} baseSha
 * @returns {string[]} repo-relative paths changed vs base (ACMR)
 */
export function listChangedPaths(repoRoot, baseSha) {
  if (!/^[0-9a-f]{40}$/i.test(baseSha)) {
    throw new Error(`test-hygiene: invalid changed base ${baseSha}`);
  }
  return execFileSync(
    'git',
    ['diff', '--name-only', '--diff-filter=ACMR', `${baseSha}...HEAD`],
    { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  )
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
}

/**
 * @param {string[]} changedPaths
 * @returns {'full' | 'changed'}
 */
export function hygieneScanMode(changedPaths) {
  return changedPaths.some(path => HYGIENE_TOOLING.test(path))
    ? 'full'
    : 'changed';
}

/**
 * @param {string[]} changedPaths
 * @returns {string[]}
 */
export function changedTestFiles(changedPaths) {
  return changedPaths.filter(
    path => TEST_FILE_NAME.test(path) && isScannedTestFile(path)
  );
}

/**
 * Resolve the Aff PR scan set. `null` means full-tree (caller uses git ls-files).
 * @param {string} repoRoot
 * @param {string | undefined} baseSha
 * @returns {{ mode: 'full' | 'changed', files: string[] | null }}
 */
export function resolveHygieneScan(repoRoot, baseSha) {
  if (!baseSha) return { mode: 'full', files: null };
  const changed = listChangedPaths(repoRoot, baseSha);
  const mode = hygieneScanMode(changed);
  if (mode === 'full') return { mode, files: null };
  return { mode, files: changedTestFiles(changed) };
}
