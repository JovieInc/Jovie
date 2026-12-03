import assert from 'node:assert/strict';
/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Workflow} Workflow */
/** @param {Workflow} current @param {Workflow} baseline */
export function normalizeSecurityMigration(current, baseline) {
  current = structuredClone(current);
  const actualHistory = current.jobs.security.steps.find(
    step => step.name === 'Fetch full-blob source ancestry'
  );
  const previousHistory = baseline.jobs.security.steps.find(
    step => step.name === 'Fetch full-blob source ancestry'
  );
  if (actualHistory.run !== previousHistory.run) {
    assert.equal(
      actualHistory.run,
      String.raw`set -euo pipefail
if [[ -f .github/scripts/security-source-history.sh ]]; then
  bash .github/scripts/security-source-history.sh
else
  # Older source heads inherit this workflow before they contain the
  # helper. Preserve their existing complete-history proof without
  # downloading or executing replacement code from another ref.
  echo 'Legacy source checkout: preparing complete full-blob history.'
  export GIT_NO_LAZY_FETCH=1 GIT_NO_REPLACE_OBJECTS=1
  [[ "$SOURCE_HEAD_SHA" =~ ^[0-9a-f]{40}$ && "$SOURCE_HEAD_SHA" != 0000000000000000000000000000000000000000 ]] || exit 1
  git check-ref-format "refs/heads/$TARGET_BASE_REF"
  [[ "$(git rev-parse HEAD)" == "$SOURCE_HEAD_SHA" ]] || exit 1
  [[ -z "$(git config --get extensions.partialClone || true)" ]] || exit 1
  [[ -z "$(git config --get-regexp '^remote\..*\.partialclonefilter$' || true)" ]] || exit 1
  while read -r key value; do
    [[ -z "$key" ]] && continue
    [[ "$(git config --bool --get "$key")" != true ]] || exit 1
  done < <(git config --get-regexp '^remote\..*\.promisor$' || true)
  for marker in "$(git rev-parse --git-path objects/pack)"/*.promisor; do
    [[ ! -e "$marker" ]] || exit 1
  done
  [[ ! -s "$(git rev-parse --git-path info/grafts)" ]] || exit 1
  [[ -z "$(git for-each-ref --format='%(refname)' refs/replace/)" ]] || exit 1
  set -- --no-tags --no-auto-maintenance --no-write-commit-graph
  if [[ "$(git rev-parse --is-shallow-repository)" == true ]]; then
    set -- "$@" --unshallow
  fi
  git -c fetch.fsckObjects=true fetch "$@" origin \
    "+$SOURCE_HEAD_SHA:refs/remotes/origin/security-evidence-head" \
    "+refs/heads/$TARGET_BASE_REF:refs/remotes/origin/$TARGET_BASE_REF"
  [[ "$(git rev-parse HEAD)" == "$SOURCE_HEAD_SHA" ]] || exit 1
  [[ "$(git rev-parse --is-shallow-repository)" == false ]] || exit 1
  git rev-list --objects --missing=error \
    "$SOURCE_HEAD_SHA" "refs/remotes/origin/$TARGET_BASE_REF" >/dev/null
  git fsck --no-reflogs --no-dangling \
    "$SOURCE_HEAD_SHA" "refs/remotes/origin/$TARGET_BASE_REF"
  [[ "$(git rev-parse HEAD)" == "$SOURCE_HEAD_SHA" ]] || exit 1
fi
`
    );
    actualHistory.run = previousHistory.run;
  }
  const actualScan = current.jobs.security.steps.find(
    step => step.name === 'Scan the exact source diff'
  );
  const previousScan = baseline.jobs.security.steps.find(
    step => step.name === 'Scan the exact source diff'
  );
  if (actualScan.run !== previousScan.run) {
    assert.equal(
      actualScan.env.SOURCE_HEAD_SHA,
      '${{ github.event.pull_request.head.sha }}'
    );
    assert.equal(actualScan.env.TARGET_BASE_REF, '${{ github.base_ref }}');
    delete actualScan.env.SOURCE_HEAD_SHA;
    delete actualScan.env.TARGET_BASE_REF;
    const prefix =
      'set -euo pipefail\ntest "$(git rev-parse HEAD)" = "$SOURCE_HEAD_SHA"\n' +
      '# The preparation step proved this exact local base/source history.\n' +
      '# Refreshing the branch here could invalidate its bounded proof.\n' +
      'base_sha="$(git merge-base "origin/$TARGET_BASE_REF" HEAD)"\n';
    assert.ok(actualScan.run.startsWith(prefix));
    actualScan.run = actualScan.run.replace(
      prefix,
      'git fetch --no-tags origin "${{ github.base_ref }}"\nbase_sha="$(git merge-base "origin/${{ github.base_ref }}" HEAD)"\n'
    );
  }
  return current;
}
