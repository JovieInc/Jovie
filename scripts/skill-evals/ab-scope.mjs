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
