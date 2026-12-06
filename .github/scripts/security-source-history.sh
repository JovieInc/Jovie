#!/usr/bin/env bash
# JOV-16231: fetch full blobs for the complete source scan range, not all history.
# This keeps HEAD and scanner arguments unchanged. Deep/ambiguous history falls
# back to the previous full-ancestry fetch; missing objects never become a pass.
set -euo pipefail

SOURCE_HEAD_SHA="${SOURCE_HEAD_SHA:-}"
TARGET_BASE_REF="${TARGET_BASE_REF:-}"
export GIT_NO_LAZY_FETCH=1 GIT_NO_REPLACE_OBJECTS=1

fail() {
  echo "::error title=Source security history incomplete::$*" >&2
  exit 1
}

assert_head() {
  [[ "$(git rev-parse --verify HEAD^{commit})" == "$SOURCE_HEAD_SHA" ]] \
    || fail 'checkout no longer matches the exact source head'
}

[[ "$SOURCE_HEAD_SHA" =~ ^[0-9a-f]{40}$ ]] \
  && [[ "$SOURCE_HEAD_SHA" != 0000000000000000000000000000000000000000 ]] \
  || fail 'SOURCE_HEAD_SHA must be an exact nonzero commit id'
git check-ref-format "refs/heads/$TARGET_BASE_REF" \
  || fail 'TARGET_BASE_REF must name a branch'
assert_head
[[ -z "$(git config --get extensions.partialClone || true)" ]] \
  || fail 'partial clones cannot prove full-blob scan coverage'
[[ -z "$(git config --get-regexp '^remote\..*\.partialclonefilter$' || true)" ]] \
  || fail 'filtered remotes cannot prove full-blob scan coverage'
while read -r key value; do
  [[ -z "$key" ]] && continue
  [[ "$(git config --bool --get "$key")" != true ]] \
    || fail 'promisor remotes cannot prove full-blob scan coverage'
done < <(git config --get-regexp '^remote\..*\.promisor$' || true)
for marker in "$(git rev-parse --git-path objects/pack)"/*.promisor; do
  [[ ! -e "$marker" ]] || fail 'promisor packs cannot prove full-blob scan coverage'
done
[[ ! -s "$(git rev-parse --git-path info/grafts)" ]] \
  || fail 'grafted history cannot prove original commit coverage'
[[ -z "$(git for-each-ref --format='%(refname)' refs/replace/)" ]] \
  || fail 'replacement objects cannot prove original commit coverage'

history_tmp="$(mktemp -d "${TMPDIR:-/tmp}/security-source-history.XXXXXX")"
trap 'rm -rf "$history_tmp"' EXIT
head_ref=refs/remotes/origin/security-evidence-head
base_ref="refs/remotes/origin/$TARGET_BASE_REF"

fetch_history() {
  assert_head
  # No filters, tags, sibling branches or submodule fetches. Explicit refspecs
  # retain the immutable source head while refreshing the actual base branch.
  # Background maintenance can rewrite .git/shallow between consecutive fetches.
  git -c fetch.fsckObjects=true fetch --quiet --no-tags --no-recurse-submodules \
    --no-auto-maintenance --no-write-commit-graph \
    "$@" origin "+$SOURCE_HEAD_SHA:$head_ref" \
    "+refs/heads/$TARGET_BASE_REF:$base_ref" \
    || fail 'full-blob source/base fetch failed'
  assert_head
  [[ "$(git rev-parse --verify "$head_ref^{commit}")" == "$SOURCE_HEAD_SHA" ]] \
    || fail 'fetch changed the exact source reference'
}

range_is_complete() {
  local boundary parent base_epoch
  git merge-base --all "$base_ref" "$SOURCE_HEAD_SHA" >"$history_tmp/bases" \
    || return 1
  scan_base="$(head -n 1 "$history_tmp/bases")"
  [[ "$scan_base" =~ ^[0-9a-f]{40}$ ]] || return 1
  if [[ "$(git rev-parse --is-shallow-repository)" == true ]]; then
    # Multiple merge bases take the full-history path so the scanner receives
    # precisely the same merge-base choice as a complete checkout.
    [[ "$(wc -l <"$history_tmp/bases" | tr -d ' ')" == 1 ]] || return 1
    # Checking both tips matters: an unseen base-side merge could otherwise
    # hide a newer common ancestor and change the exact PR commit set.
    git rev-list "$SOURCE_HEAD_SHA" "$base_ref" "^$scan_base" \
      >"$history_tmp/relevant" || fail 'cannot enumerate source/base ancestry'
    while IFS= read -r boundary; do
      [[ -n "$boundary" ]] || continue
      if grep -qxF "$boundary" "$history_tmp/relevant"; then
        return 1
      fi
    done <"$(git rev-parse --git-path shallow)"
    # go-git (TruffleHog) loads the base parents even when Git excludes the
    # base itself. A shallow base with missing parents is not scanner-ready.
    git cat-file commit "$scan_base" | sed -n '/^$/q; s/^parent //p' \
      >"$history_tmp/base-parents" || fail 'cannot read the scan base'
    if [[ -s "$history_tmp/base-parents" ]] \
      && grep -qxF "$scan_base" "$(git rev-parse --git-path shallow)"; then
      return 1
    fi
    while IFS= read -r parent; do
      git cat-file -e "$parent^{commit}" 2>/dev/null || return 1
    done <"$history_tmp/base-parents"
    # go-git's date-ordered merge-base walk can enter shallow ancestry when
    # a source commit sorts before the base. Keep the exact original HEAD and
    # use complete history for any source-range clock skew, not only at HEAD.
    base_epoch="$(git show -s --format=%ct "$scan_base")"
    git log --format=%ct "$scan_base..$SOURCE_HEAD_SHA" \
      >"$history_tmp/source-dates" || fail 'cannot inspect scan commit ordering'
    [[ -s "$history_tmp/source-dates" ]] || return 1
    awk -v base="$base_epoch" '$1 <= base { skew = 1 } END { exit skew }' \
      "$history_tmp/source-dates" || return 1
  fi
  # Include excluded-base trees and every reachable parent tree, not merely
  # blobs surviving in HEAD. This catches introduced-then-deleted secrets and
  # blobs used only by a merged side branch. Reject corruption before scanning.
  git rev-list --objects --missing=error "$SOURCE_HEAD_SHA" "$base_ref" \
    >"$history_tmp/objects" || fail 'scan history contains missing objects'
  if ! git fsck --no-reflogs --no-dangling "$SOURCE_HEAD_SHA" "$base_ref" \
    >"$history_tmp/fsck" 2>&1; then
    cat "$history_tmp/fsck" >&2
    fail 'scan history contains missing or corrupt objects'
  fi
  assert_head
  return 0
}

mode=full
if [[ "$(git rev-parse --is-shallow-repository)" == true ]]; then
  for depth in 64 256; do
    fetch_history "--depth=$depth"
    if range_is_complete; then
      mode="bounded depth=$depth"
      break
    fi
  done
  if [[ "$mode" == full ]]; then
    if [[ "$(git rev-parse --is-shallow-repository)" == true ]]; then
      fetch_history --unshallow
    else
      fetch_history
    fi
    [[ "$(git rev-parse --is-shallow-repository)" == false ]] \
      || fail 'upstream did not provide complete fallback history'
    range_is_complete || fail 'source and base have no provable common ancestry'
  fi
else
  fetch_history
  range_is_complete || fail 'source and base have no provable common ancestry'
fi
assert_head
printf 'Prepared full-blob source history (%s): %s..%s (%s commits).\n' \
  "$mode" "$scan_base" "$SOURCE_HEAD_SHA" \
  "$(git rev-list --count "$scan_base..$SOURCE_HEAD_SHA")"
