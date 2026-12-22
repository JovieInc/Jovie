#!/usr/bin/env bash
set -euo pipefail
[[ "$EXPECTED_HEAD" =~ ^[0-9a-f]{40}$ ]]
[[ "$BASE_BRANCH" =~ ^[A-Za-z0-9._/-]+$ ]]
test "$(git rev-parse HEAD)" = "$EXPECTED_HEAD"
export GIT_NO_LAZY_FETCH=1
if [[ "$EVENT_NAME" == pull_request ]]; then
  base_tip="$(git rev-parse --verify "refs/remotes/origin/${BASE_BRANCH}^{commit}")"
  COVERAGE_BASE="$(git merge-base "$base_tip" "$EXPECTED_HEAD")"
else
  COVERAGE_BASE="$MERGE_GROUP_BASE"
fi
[[ "$COVERAGE_BASE" =~ ^[0-9a-f]{40}$ ]]
git cat-file -e "${COVERAGE_BASE}^{commit}"
echo "sha=$COVERAGE_BASE" >> "$GITHUB_OUTPUT"
