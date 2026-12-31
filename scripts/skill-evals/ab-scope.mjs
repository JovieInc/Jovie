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

/** Skill/rule context is markdown (and Cursor rule) prose, not registries. */
export const AB_PROSE_EXTENSIONS = Object.freeze([
  '.md',
  '.mdc',
  '.markdown',
  '.txt',
]);

export function fileHasAbProseExtension(file) {
  const normalized = String(file).replace(/\\/g, '/');
  const slash = normalized.lastIndexOf('/');
  const name = (
    slash === -1 ? normalized : normalized.slice(slash + 1)
  ).toLowerCase();
  return AB_PROSE_EXTENSIONS.some(ext => name.endsWith(ext));
}

export function fileInAbScope(file) {
  const normalized = String(file).replace(/\\/g, '/');
  if (!fileHasAbProseExtension(normalized)) return false;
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

/**
 * @param {string} base
 * @param {string} head
 * @param {{ cwd?: string, env?: NodeJS.ProcessEnv }} [opts]
 */
export function gitChangedFiles(base, head, { cwd = process.cwd(), env } = {}) {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      ...(env ? { env } : {}),
    }).trim();
  if (!/^[0-9a-f]{40}$/.test(base) || !/^[0-9a-f]{40}$/.test(head)) {
    throw new Error('gitChangedFiles requires full 40-char base and head SHAs');
  }
  return git('diff', '--no-renames', '--name-only', '-z', base, head)
    .split('\0')
    .filter(Boolean);
}
