#!/usr/bin/env bash
# Ensure merge_group.base_sha is materialized for turbo --affected after a
# depth-1 checkout. Same blobless base-branch deepen pattern as exact-head
# coverage; omits vitest-specific warmup diffs.
set -euo pipefail
[[ "$EXPECTED_HEAD" =~ ^[0-9a-f]{40}$ ]]
[[ "$MERGE_GROUP_BASE" =~ ^[0-9a-f]{40}$ ]]
[[ "$BASE_BRANCH" =~ ^[A-Za-z0-9._/-]+$ ]]
test "$(git rev-parse HEAD)" = "$EXPECTED_HEAD"
AUTH_HEADER="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\n')"
git -c maintenance.auto=false -c gc.auto=0 \
  -c http.https://github.com/.extraheader= -c "http.https://github.com/.extraheader=$AUTH_HEADER" \
  fetch --no-tags --unshallow --filter=blob:none origin "+refs/heads/${BASE_BRANCH}:refs/remotes/origin/${BASE_BRANCH}"
GIT_NO_LAZY_FETCH=1 git cat-file -e "${MERGE_GROUP_BASE}^{commit}"
