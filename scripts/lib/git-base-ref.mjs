import { spawnSync } from 'node:child_process';

/**
 * Ref names to try for a diff base (JOV-10351). A bare branch name resolves
 * to its remote-tracking ref first, then the local branch; a name that is
 * already qualified (origin/main, refs/...) is never prefixed again.
 * @returns {string[]}
 */
export function baseRefCandidates(base) {
  const b = base.trim();
  if (/^(?:origin\/|refs\/)/.test(b)) return [b];
  return [`origin/${b}`, b];
}

/**
 * The first candidate that names a commit, or null when none does. Callers
 * must fail on null instead of treating it as 'no changes' (JOV-10351).
 * @returns {string|null}
 */
export function resolveBaseRef(cwd, base) {
  for (const candidate of baseRefCandidates(base))
    if (
      spawnSync(
        'git',
        ['rev-parse', '--verify', '--quiet', `${candidate}^{commit}`],
        {
          cwd,
          stdio: 'ignore',
        }
      ).status === 0
    )
      return candidate;
  return null;
}

export function gitOutput(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}

/** Changed files vs the merge-base, including uncommitted and untracked.
 *  `base` must be a ref that resolves to a commit (see resolveBaseRef).
 *  A supplied head limits the result to committed paths.
 *  @param {string} cwd
 *  @param {string} base
 *  @param {string} [head]
 */
export function changedFiles(cwd, base, head) {
  const mb =
    gitOutput(cwd, ['merge-base', base, head ?? 'HEAD']) ||
    gitOutput(cwd, ['rev-parse', base]);
  if (!mb) return { mergeBase: '', files: [] };
  /** @type {{filename:string, previous_filename:string|undefined, status:string, patch:string}[]} */
  const rows = gitOutput(cwd, [
    'diff',
    '--name-status',
    '-M',
    mb,
    ...(head ? [head] : []),
  ])
    .split('\n')
    .filter(Boolean)
    .map(row => {
      const [code, from, to] = row.split('\t');
      return {
        filename: to ?? from,
        previous_filename: to ? from : undefined,
        status: code.startsWith('A')
          ? 'added'
          : code.startsWith('D')
            ? 'removed'
            : code.startsWith('R')
              ? 'renamed'
              : 'modified',
        patch: '',
      };
    });
  if (head) return { mergeBase: mb, files: rows };
  const seen = new Set(rows.map(r => r.filename));
  for (const f of gitOutput(cwd, ['ls-files', '--others', '--exclude-standard'])
    .split('\n')
    .filter(Boolean))
    if (!seen.has(f))
      rows.push({
        filename: f,
        previous_filename: undefined,
        status: 'added',
        patch: '',
      });
  return { mergeBase: mb, files: rows };
}
