#!/usr/bin/env bash
# JOV-17669: prepare the exact source scan range without fetching every
# historical blob. The fast path fetches commits and trees blobless, hydrates
# only the blobs the exact range diffs touch, and builds a rewritten range
# repository for TruffleHog so its clone never needs outside-range history.
# Deep/ambiguous history falls back to the previous full-blob fetch; missing
# objects never become a pass.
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
scan_dir="$(git rev-parse --absolute-git-dir)/security-scan"
rm -rf "$scan_dir"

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

clear_promisor_state() {
  git config --unset-all remote.origin.promisor || true
  git config --unset-all remote.origin.partialclonefilter || true
  git config --unset-all extensions.partialClone || true
  local objects_dir
  objects_dir="$(cd "$(git rev-parse --git-path objects)" && pwd)"
  rm -f "$objects_dir"/pack/*.promisor
}

fetch_blobless_history() {
  assert_head
  git -c fetch.fsckObjects=true fetch --quiet --no-tags --no-recurse-submodules \
    --no-auto-maintenance --no-write-commit-graph --filter=blob:none \
    "$@" origin "+$SOURCE_HEAD_SHA:$head_ref" \
    "+refs/heads/$TARGET_BASE_REF:$base_ref" \
    || return 1
  assert_head
  [[ "$(git rev-parse --verify "$head_ref^{commit}")" == "$SOURCE_HEAD_SHA" ]] \
    || return 1
}

history_shape_complete() {
  local boundary parent base_epoch
  git merge-base --all "$base_ref" "$SOURCE_HEAD_SHA" >"$history_tmp/bases" \
    || return 1
  scan_base="$(head -n 1 "$history_tmp/bases")"
  [[ "$scan_base" =~ ^[0-9a-f]{40}$ ]] || return 1
  if [[ "$(git rev-parse --is-shallow-repository)" == true ]]; then
    [[ "$(wc -l <"$history_tmp/bases" | tr -d ' ')" == 1 ]] || return 1
    git rev-list "$SOURCE_HEAD_SHA" "$base_ref" "^$scan_base" \
      >"$history_tmp/relevant" || return 1
    while IFS= read -r boundary; do
      [[ -n "$boundary" ]] || continue
      if grep -qxF "$boundary" "$history_tmp/relevant"; then
        return 1
      fi
    done <"$(git rev-parse --git-path shallow)"
    git cat-file commit "$scan_base" | sed -n '/^$/q; s/^parent //p' \
      >"$history_tmp/base-parents" || return 1
    if [[ -s "$history_tmp/base-parents" ]] \
      && grep -qxF "$scan_base" "$(git rev-parse --git-path shallow)"; then
      return 1
    fi
    while IFS= read -r parent; do
      git cat-file -e "$parent^{commit}" 2>/dev/null || return 1
    done <"$history_tmp/base-parents"
    base_epoch="$(git show -s --format=%ct "$scan_base")"
    git log --format=%ct "$scan_base..$SOURCE_HEAD_SHA" \
      >"$history_tmp/source-dates" || return 1
    [[ -s "$history_tmp/source-dates" ]] || return 1
    awk -v base="$base_epoch" '$1 <= base { skew = 1 } END { exit skew }' \
      "$history_tmp/source-dates" || return 1
  fi
  git rev-list --objects --missing=error --filter=blob:none \
    "$SOURCE_HEAD_SHA" "$base_ref" >/dev/null || return 1
  assert_head
  return 0
}

lookup_map() {
  awk -v key="$1" '$1 == key { print $2; found = 1; exit } END { exit !found }' \
    "$history_tmp/map"
}

rewrite_commit() {
  local orig="$1" parents="$2" template="$3"
  local raw="$history_tmp/commit.raw" out="$history_tmp/rewritten.raw"
  git cat-file commit "$orig" >"$raw" || return 1
  awk -v parents="$parents" '
    BEGIN { in_header = 1; skip_sig = 0 }
    in_header && /^$/ { print ""; in_header = 0; next }
    in_header && /^parent / { next }
    in_header && /^gpgsig / { skip_sig = 1; next }
    in_header && skip_sig && /^ / { next }
    in_header && skip_sig && !/^ / { skip_sig = 0 }
    in_header && /^tree / {
      print
      if (parents != "") {
        count = split(parents, list, " ")
        for (i = 1; i <= count; i++) print "parent " list[i]
      }
      next
    }
    { print }
  ' "$raw" >"$out" || return 1
  git --git-dir="$template/.git" hash-object -t commit -w --stdin <"$out"
}

prepare_blobless_scan() {
  local scan_base="$1" main_objects template mapped_base mapped_head
  local commit parents parent mapped base_parents
  local raw="$history_tmp/raw" blobs="$history_tmp/blobs"
  local range_file="$history_tmp/range" outside_file="$history_tmp/outside"
  local map_file="$history_tmp/map"

  git log --format= --raw --no-abbrev --no-renames --no-merges --root -r \
    "$scan_base..$SOURCE_HEAD_SHA" >"$raw" || return 1
  git diff --raw --no-abbrev --no-renames "$scan_base" "$SOURCE_HEAD_SHA" \
    >>"$raw" || return 1
  awk '
    /^:/ {
      oldmode = $1; sub(/^:/, "", oldmode)
      newmode = $2; oldsha = $3; newsha = $4
      if (oldmode ~ /^(100644|100755|120000)$/ && oldsha !~ /^0+$/) print oldsha
      if (newmode ~ /^(100644|100755|120000)$/ && newsha !~ /^0+$/) print newsha
    }
  ' "$raw" | sort -u >"$blobs" || return 1

  if [[ -s "$blobs" ]]; then
    split -l 500 "$blobs" "$history_tmp/blobchunk." || return 1
    for chunk in "$history_tmp"/blobchunk.*; do
      [[ -e "$chunk" ]] || continue
      git -c fetch.negotiationAlgorithm=noop -c fetch.fsckObjects=true fetch --quiet \
        --no-tags --no-write-fetch-head --recurse-submodules=no \
        --no-auto-maintenance --no-write-commit-graph --filter=blob:none \
        --stdin origin <"$chunk" || return 1
    done
  fi

  clear_promisor_state

  if [[ -s "$blobs" ]]; then
    git cat-file --batch-check='%(objectname) %(objecttype)' <"$blobs" \
      >"$history_tmp/blobcheck" || return 1
    if grep -qv ' blob$' "$history_tmp/blobcheck"; then return 1; fi
    [[ "$(wc -l <"$history_tmp/blobcheck" | tr -d ' ')" == "$(wc -l <"$blobs" | tr -d ' ')" ]] || return 1
  fi

  git rev-list --objects --missing=error --filter=blob:none \
    "$SOURCE_HEAD_SHA" "$base_ref" >/dev/null || return 1
  git log --patch --full-history "$scan_base..$SOURCE_HEAD_SHA" >/dev/null || return 1
  git diff -U0 --no-color --no-ext-diff "$scan_base" "$SOURCE_HEAD_SHA" >/dev/null || return 1

  git rev-list --reverse --topo-order "$scan_base..$SOURCE_HEAD_SHA" >"$range_file" || return 1
  [[ -s "$range_file" ]] || return 1
  : >"$outside_file"
  while IFS= read -r commit; do
    [[ -n "$commit" ]] || continue
    git cat-file commit "$commit" >"$history_tmp/commit.raw" || return 1
    while IFS= read -r parent; do
      [[ -n "$parent" ]] || continue
      if [[ "$parent" != "$scan_base" ]] && ! grep -qxF "$parent" "$range_file"; then
        printf '%s\n' "$parent" >>"$outside_file"
      fi
    done < <(sed -n '/^$/q; s/^parent //p' "$history_tmp/commit.raw")
  done <"$range_file"
  sort -u "$outside_file" -o "$outside_file" || return 1
  while IFS= read -r parent; do
    [[ -n "$parent" ]] || continue
    git cat-file -e "$parent^{commit}" 2>/dev/null || return 1
    git cat-file -e "$parent^{tree}" 2>/dev/null || return 1
  done <"$outside_file"

  main_objects="$(cd "$(git rev-parse --git-path objects)" && pwd)"
  template="$scan_dir/template"
  mkdir -p "$scan_dir" || return 1
  git init -q "$template" || return 1
  rm -rf "$template/.git/objects"
  cp -al "$main_objects" "$template/.git/objects" 2>/dev/null \
    || cp -a "$main_objects" "$template/.git/objects" || return 1
  git --git-dir="$template/.git" config gc.auto 0
  git --git-dir="$template/.git" config maintenance.auto false

  : >"$map_file"
  while IFS= read -r parent; do
    [[ -n "$parent" ]] || continue
    mapped="$(rewrite_commit "$parent" "" "$template")" || return 1
    printf '%s %s\n' "$parent" "$mapped" >>"$map_file"
  done <"$outside_file"

  base_parents=""
  while IFS= read -r parent; do
    [[ -n "$parent" ]] || continue
    mapped="$(lookup_map "$parent")" || return 1
    base_parents="${base_parents:+$base_parents }$mapped"
  done <"$outside_file"
  mapped_base="$(rewrite_commit "$scan_base" "$base_parents" "$template")" || return 1
  printf '%s %s\n' "$scan_base" "$mapped_base" >>"$map_file"

  mapped_head=""
  while IFS= read -r commit; do
    [[ -n "$commit" ]] || continue
    git cat-file commit "$commit" >"$history_tmp/commit.raw" || return 1
    parents=""
    while IFS= read -r parent; do
      [[ -n "$parent" ]] || continue
      if [[ "$parent" == "$scan_base" ]]; then
        mapped="$mapped_base"
      else
        mapped="$(lookup_map "$parent")" || return 1
      fi
      parents="${parents:+$parents }$mapped"
    done < <(sed -n '/^$/q; s/^parent //p' "$history_tmp/commit.raw")
    mapped="$(rewrite_commit "$commit" "$parents" "$template")" || return 1
    printf '%s %s\n' "$commit" "$mapped" >>"$map_file"
    if [[ "$commit" == "$SOURCE_HEAD_SHA" ]]; then
      mapped_head="$mapped"
    fi
  done <"$range_file"
  [[ -n "$mapped_head" ]] || return 1

  git --git-dir="$template/.git" update-ref refs/heads/scan-head "$mapped_head" || return 1
  git --git-dir="$template/.git" symbolic-ref HEAD refs/heads/scan-head || return 1
  git -C "$template" read-tree HEAD || return 1

  [[ "$(GIT_NO_LAZY_FETCH=1 git -C "$template" merge-base "$mapped_head" "$mapped_base")" == "$mapped_base" ]] || return 1
  GIT_NO_LAZY_FETCH=1 git -C "$template" rev-list --objects --missing=error --filter=blob:none "$mapped_head" >/dev/null || return 1
  GIT_NO_LAZY_FETCH=1 git -C "$template" log --patch --date=iso-strict --pretty=fuller --notes --full-index --full-history "$mapped_head" "^$mapped_base" >/dev/null || return 1
  [[ -z "$(GIT_NO_LAZY_FETCH=1 git -C "$template" diff -p --cached --full-history --diff-filter=AM --date=iso-strict)" ]] || return 1

  printf '%s\n' "$template" >"$scan_dir/repo"
  printf '%s\n' "$mapped_base" >"$scan_dir/base"
  printf '%s\n' "$scan_base" >"$scan_dir/original-base"
  awk '{ print $2, $1 }' "$map_file" >"$scan_dir/commit-map"
  mkdir -p "$scan_dir/wrapper-bin"
  local real_git template_q real_git_q
  real_git="$(command -v git)"
  printf -v template_q '%q' "$template"
  printf -v real_git_q '%q' "$real_git"
  cat >"$scan_dir/wrapper-bin/git" <<EOF
#!/usr/bin/env bash
if [[ "\${1:-}" == clone ]]; then
  shift
  dest="\${@: -1}"
  rm -rf "\$dest"
  cp -al $template_q "\$dest" 2>/dev/null || cp -a $template_q "\$dest" || exit 1
  exit 0
fi
exec $real_git_q "\$@"
EOF
  chmod +x "$scan_dir/wrapper-bin/git"
  printf '%s\n' "$scan_dir/wrapper-bin" >"$scan_dir/wrapper"
  return 0
}

mode=""
if [[ "$(git rev-parse --is-shallow-repository)" == true ]]; then
  for depth in 64 256; do
    if ! fetch_blobless_history "--depth=$depth"; then
      break
    fi
    if history_shape_complete; then
      if prepare_blobless_scan "$scan_base"; then
        mode="bounded depth=$depth blobless diff-hydrated"
        break
      fi
      rm -rf "$scan_dir"
    fi
  done
  if [[ -z "$mode" ]]; then
    clear_promisor_state
    for depth in 64 256; do
      fetch_history "--refetch" "--depth=$depth"
      if range_is_complete; then
        mode="bounded depth=$depth"
        break
      fi
    done
    if [[ -z "$mode" ]]; then
      if [[ "$(git rev-parse --is-shallow-repository)" == true ]]; then
        fetch_history "--refetch" --unshallow
      else
        fetch_history "--refetch"
      fi
      [[ "$(git rev-parse --is-shallow-repository)" == false ]] \
        || fail 'upstream did not provide complete fallback history'
      range_is_complete || fail 'source and base have no provable common ancestry'
      mode="full"
    fi
  fi
else
  fetch_history
  range_is_complete || fail 'source and base have no provable common ancestry'
  mode="full"
fi
assert_head
printf 'Prepared source history (%s): %s..%s (%s commits).\n' \
  "$mode" "$scan_base" "$SOURCE_HEAD_SHA" \
  "$(git rev-list --count "$scan_base..$SOURCE_HEAD_SHA")"
