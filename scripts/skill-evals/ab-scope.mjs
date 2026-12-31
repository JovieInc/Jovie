import { execFileSync } from 'node:child_process';

/** Paths whose prose edits require a blind A/B receipt (JOV-18435). */
export const SCOPED_PREFIXES = Object.freeze([
  'AGENTS.md',
  'CLAUDE.md',
  '.claude/rules/',
  'canon/',
  '.claude/skills/',
  '.agents/skills/',
]);

export function fileInAbScope(file) {
  const normalized = String(file).replace(/\\/g, '/');
  return SCOPED_PREFIXES.some(
    prefix =>
      normalized === prefix ||
      (prefix.endsWith('/') && normalized.startsWith(prefix))
  );
}

export function listScopedChanges(files) {
  return [...new Set(files.filter(fileInAbScope))].sort();
}

export function requiresAbReceipt(files) {
  return listScopedChanges(files).length > 0;
}

/** True when every scoped path only removes lines (revert/delete), never adds. */
export function scopedChangesArePureRemoval(
  base,
  head,
  paths,
  { cwd = process.cwd() } = {}
) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  try {
    for (const path of paths) {
      const diff = git('diff', '--no-color', base, head, '--', path);
      for (const line of diff.split('\n')) {
        if (line.startsWith('+') && !line.startsWith('+++')) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function gitChangedFiles(base, head, { cwd = process.cwd() } = {}) {
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  if (!/^[0-9a-f]{40}$/.test(base) || !/^[0-9a-f]{40}$/.test(head)) {
    throw new Error('gitChangedFiles requires full 40-char base and head SHAs');
  }
  return git('diff', '--no-renames', '--name-only', '-z', base, head)
    .split('\0')
    .filter(Boolean);
}
