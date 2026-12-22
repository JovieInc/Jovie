#!/usr/bin/env bash
set -euo pipefail
[[ "$EXPECTED_HEAD" =~ ^[0-9a-f]{40}$ ]]
[[ "$MERGE_GROUP_BASE" =~ ^[0-9a-f]{40}$ ]]
[[ "$BASE_BRANCH" =~ ^[A-Za-z0-9._/-]+$ ]]
export GIT_NO_REPLACE_OBJECTS=1 GIT_NO_LAZY_FETCH=1
git check-ref-format "refs/heads/${BASE_BRANCH}"
test "$(git rev-parse HEAD)" = "$EXPECTED_HEAD"

scm_ready() {
  [[ "$(git rev-parse --is-shallow-repository)" == false ]] &&
    git cat-file -e "${MERGE_GROUP_BASE}^{commit}" 2>/dev/null &&
    git cat-file -e "${MERGE_GROUP_BASE}^{tree}" 2>/dev/null &&
    git merge-base --is-ancestor "$MERGE_GROUP_BASE" "$EXPECTED_HEAD" 2>/dev/null
}

if scm_ready; then
  echo "[queue-scm] Reusing exact base $MERGE_GROUP_BASE for head $EXPECTED_HEAD"
  exit 0
fi

scm_error="::error::Exact SCM base $MERGE_GROUP_BASE is unavailable or not an ancestor of $EXPECTED_HEAD; refusing to run affected unit tests."
if [[ "${SCM_BASE_LOCAL_ONLY:-}" == true ]]; then
  echo "$scm_error" >&2
  exit 1
fi

AUTH_HEADER="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\n')"
export GIT_TERMINAL_PROMPT=0 GIT_TRACE_CURL=0 GIT_CURL_VERBOSE=0
budget=85
SECONDS=0
attempt=0
status=1
for delay in 0 5 12 18; do
  remaining=$((budget - SECONDS - 2))
  (( remaining > delay )) || break
  if (( delay )); then sleep "$delay"; fi
  limit=$((budget - SECONDS - 2))
  (( limit > 0 )) || break
  if (( limit > budget / 2 )); then limit=$((budget / 2)); fi
  attempt=$((attempt + 1))
  depth=()
  if [[ "$(git rev-parse --is-shallow-repository)" == true ]]; then
    depth=(--unshallow)
  fi
  if timeout --kill-after=1s "${limit}s" git -c maintenance.auto=false -c gc.auto=0 \
    -c http.https://github.com/.extraheader= -c "http.https://github.com/.extraheader=$AUTH_HEADER" \
    fetch --atomic --no-tags --no-recurse-submodules "${depth[@]}" --filter=blob:none origin \
    "+refs/heads/${BASE_BRANCH}:refs/remotes/origin/${BASE_BRANCH}" "$EXPECTED_HEAD" "$MERGE_GROUP_BASE"; then
    if ! scm_ready; then
      echo "$scm_error" >&2
      exit 1
    fi
    echo "[queue-scm] Exact base $MERGE_GROUP_BASE for head $EXPECTED_HEAD verified on attempt $attempt"
    exit 0
  else
    status=$?
    echo "::warning::[queue-scm] Metadata attempt $attempt exited $status." >&2
  fi
done
echo "::error::[queue-scm] Metadata fetch failed after $attempt attempt(s); refusing to run affected unit tests." >&2
exit "$status"
