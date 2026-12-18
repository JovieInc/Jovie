import { spawnSync } from 'node:child_process';

function git(repoRoot, args) {
  const result = spawnSync('git', args, {
    maxBuffer: 256 * 1024 * 1024,
    cwd: repoRoot,
    encoding: 'utf8',
  });
  return {
    code: result.status,
    output: (result.stdout ?? '') + (result.stderr ?? ''),
  };
}

export function changedFilesSince(repoRoot, baseRef, comparison = null) {
  // In a merged tree the working tree is HEAD plus the base, so a
  // `baseRef...HEAD` range reports the base's own commits as if this PR had
  // made them. Comparing the working tree against the commit that was merged
  // in reports only what this PR adds on top of it.
  const args =
    comparison?.mode === 'merged-tree'
      ? ['diff', '--name-only', '--diff-filter=ACDMRT', comparison.ref]
      : ['diff', '--name-only', '--diff-filter=ACDMRT', `${baseRef}...HEAD`];
  const result = git(repoRoot, args);
  if (result.code !== 0) return null;
  return result.output
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
}

/**
 * Which revision the head is compared against.
 *
 * A standalone checkout has no merge in progress, and the honest baseline is
 * the fork point: that is what "this PR's changes" means. A guard lane that
 * merges the base into the working tree has no fork point left to compare
 * against — the base's own commits are in the tree — so comparing there
 * attributes every base-side change to the PR. In that case the baseline is the
 * commit that was merged, which is on the base branch; PR-side changes still
 * appear, base-side ones do not.
 *
 * Provenance is never assumed. A merge in progress with an unresolvable base
 * ref, more than one merged commit, or a merged commit that is not on the base
 * branch fails closed: the alternative is a verdict from a comparison nobody
 * can name.
 *
 * @returns {{code: 0, ref: string, mode: 'merge-base'|'merged-tree'} | {code: 1, error: string}}
 */
export function resolveComparisonBase(
  repoRoot,
  baseRef,
  { run = git, trustedRef = process.env.SOURCE_GUARD_TRUSTED_REF } = {}
) {
  // `HEAD` is the self-check baseline — the guard-file path asks for the
  // committed head tree on purpose — so it is never redirected to a merge.
  if (baseRef) {
    const requested = run(repoRoot, [
      'rev-parse',
      '--verify',
      `${baseRef}^{commit}`,
    ]);
    const head = run(repoRoot, ['rev-parse', '--verify', 'HEAD^{commit}']);
    if (
      requested.code === 0 &&
      head.code === 0 &&
      requested.output.trim() === head.output.trim()
    )
      return { code: 0, ref: head.output.trim(), mode: 'merge-base' };
  }

  // A guard lane merges the base into the tree it judges. Whether that merge is
  // still uncommitted (MERGE_HEAD) or already a commit, the base's own work is
  // in the tree, so the fork point no longer describes this head's changes.
  const mergeHead = run(repoRoot, ['rev-parse', '--verify', 'MERGE_HEAD']);
  let mergedRef = null;
  if (mergeHead.code === 0) {
    const entries = mergeHead.output
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean);
    if (entries.length !== 1)
      return {
        code: 1,
        error: `merged tree has ${entries.length} merge parents; refusing an ambiguous baseline`,
      };
    mergedRef = entries[0];
  } else {
    const parents = run(repoRoot, ['rev-list', '--parents', '-n', '1', 'HEAD']);
    if (parents.code === 0) {
      const [sha, ...rest] = parents.output.trim().split(/\s+/);
      if (sha && rest.length > 2)
        return {
          code: 1,
          error: `HEAD is an octopus merge with ${rest.length} parents; refusing an ambiguous baseline`,
        };
      // Exactly two parents: HEAD is the merged tree, and the second parent is
      // the base-side work it already contains.
      if (sha && rest.length === 2) mergedRef = rest[1];
    }
  }

  if (mergedRef) {
    if (!baseRef)
      return {
        code: 1,
        error: 'merged tree with no base ref; refusing an unnamed baseline',
      };
    const resolvedBase = run(repoRoot, [
      'rev-parse',
      '--verify',
      `${baseRef}^{commit}`,
    ]);
    const trusted = trustedRef
      ? run(repoRoot, ['rev-parse', '--verify', `${trustedRef}^{commit}`])
      : null;
    const trustedMatch =
      trusted?.code === 0 && trusted.output.trim() === mergedRef;
    const onBase =
      resolvedBase.code === 0 &&
      run(repoRoot, [
        'merge-base',
        '--is-ancestor',
        mergedRef,
        resolvedBase.output.trim(),
      ]).code === 0;
    if (!trustedMatch && !onBase)
      return {
        code: 1,
        error: `merged commit ${mergedRef.slice(0, 12)} is neither on ${baseRef} nor the guard lane's trusted ref; refusing to compare against it`,
      };
    if (resolvedBase.code !== 0 && !trustedMatch)
      return {
        code: 1,
        error: `merged tree with an unresolvable base ref ${baseRef}`,
      };
    return { code: 0, ref: mergedRef, mode: 'merged-tree' };
  }

  if (!baseRef) return { code: 1, error: 'no base ref to compare against' };
  const base = run(repoRoot, ['merge-base', baseRef, 'HEAD']);
  if (base.code !== 0)
    return { code: 1, error: `no merge base with ${baseRef}` };
  return { code: 0, ref: base.output.trim(), mode: 'merge-base' };
}
