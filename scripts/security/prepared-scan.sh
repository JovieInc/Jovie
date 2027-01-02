#!/usr/bin/env bash
# Prepared-range support for the Security Evidence secret scan (JOV-17669).
# When security-source-history.sh prepared a rewritten range repository, the
# scanners read that repository through a clone wrapper and TruffleHog's
# rewritten commit ids are mapped back to the original commits before
# classification. Without prepared metadata every helper is a no-op.

PREPARED_SCAN_DIR=""
PREPARED_SCAN_REPO=""
PREPARED_SCAN_WRAPPER=""
PREPARED_SCAN_BASE=""
PREPARED_SCAN_ORIGINAL_BASE=""
PREPARED_SCAN_MAP=""

prepared_scan_init() {
  local git_dir dir
  PREPARED_SCAN_DIR=""
  PREPARED_SCAN_REPO=""
  PREPARED_SCAN_WRAPPER=""
  PREPARED_SCAN_BASE=""
  PREPARED_SCAN_ORIGINAL_BASE=""
  PREPARED_SCAN_MAP=""
  git_dir="$(git rev-parse --absolute-git-dir 2>/dev/null || true)"
  [[ -n "$git_dir" ]] || return 0
  dir="$git_dir/security-scan"
  [[ -f "$dir/repo" && -f "$dir/base" && -f "$dir/original-base" \
    && -f "$dir/commit-map" && -f "$dir/wrapper" ]] || return 0
  PREPARED_SCAN_DIR="$dir"
  PREPARED_SCAN_REPO="$(cat "$dir/repo")"
  PREPARED_SCAN_WRAPPER="$(cat "$dir/wrapper")"
  PREPARED_SCAN_BASE="$(cat "$dir/base")"
  PREPARED_SCAN_ORIGINAL_BASE="$(cat "$dir/original-base")"
  PREPARED_SCAN_MAP="$dir/commit-map"
}

prepared_scan_validate() {
  local base_commit="$1"
  prepared_scan_init
  [[ -n "$PREPARED_SCAN_DIR" ]] || return 0
  if [[ ! "$PREPARED_SCAN_BASE" =~ ^[0-9a-f]{40}$ ]] \
    || [[ ! "$PREPARED_SCAN_ORIGINAL_BASE" =~ ^[0-9a-f]{40}$ ]] \
    || [[ "$PREPARED_SCAN_ORIGINAL_BASE" != "$base_commit" ]] \
    || [[ ! -d "$PREPARED_SCAN_REPO/.git" ]] \
    || [[ ! -d "$PREPARED_SCAN_WRAPPER" ]] \
    || [[ ! -x "$PREPARED_SCAN_WRAPPER/git" ]]; then
    echo "::error title=Prepared secret scan metadata invalid::The prepared source range does not match the exact scan base; refusing to scan." >&2
    return 1
  fi
  return 0
}

trufflehog_scan_base() {
  local base_commit="$1"
  if [[ -n "$PREPARED_SCAN_DIR" ]]; then
    printf '%s' "$PREPARED_SCAN_BASE"
  else
    printf '%s' "$base_commit"
  fi
}

trufflehog_git_uri() {
  if [[ -n "$PREPARED_SCAN_DIR" ]]; then
    printf 'file://%s' "$PREPARED_SCAN_REPO"
  else
    printf 'file://%s' "$REPO_ROOT"
  fi
}

trufflehog_run() {
  if [[ -n "$PREPARED_SCAN_WRAPPER" ]]; then
    PATH="$PREPARED_SCAN_WRAPPER:$PATH" "$@"
  else
    "$@"
  fi
}

map_prepared_trufflehog_commits() {
  local out="$1" tmp
  [[ -n "$PREPARED_SCAN_DIR" ]] || return 0
  [[ -s "$out" ]] || return 0
  tmp="$(mktemp)" || return 1
  if ! jq -c --rawfile map "$PREPARED_SCAN_MAP" '
    ($map | split("\n") | map(select(length > 0) | split(" ") | {(.[0]): .[1]}) | add // {}) as $commits
    | (.SourceMetadata.Data.Git.commit? // null) as $commit
    | if $commit != null then
        if $commits[$commit] != null then
          .SourceMetadata.Data.Git.commit = $commits[$commit]
        else
          error("unmapped prepared commit " + $commit)
        end
      else
        .
      end
  ' "$out" >"$tmp" 2>/dev/null; then
    rm -f "$tmp"
    echo "::error title=Prepared secret scan mapping failed::could not map prepared commit ids back to source commits; failing closed." >&2
    return 1
  fi
  mv "$tmp" "$out"
}
