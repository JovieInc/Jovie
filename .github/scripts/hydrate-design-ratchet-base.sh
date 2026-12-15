#!/usr/bin/env bash
set -euo pipefail

# Partial checkout has the trusted tip and fork trees. Fetch their source blobs
# before the design ratchet runs so git grep does not need a promisor fetch.
tip="${1:?trusted base SHA required}"
fork="${2:?merge-base SHA required}"
for sha in "$tip" "$fork"; do
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || exit 2
  git cat-file -e "$sha^{commit}"
done

missing="$(
  for sha in "$tip" "$fork"; do
    git ls-tree --full-tree -r --format='%(objecttype) %(objectname)' "$sha" -- \
      apps/web/app apps/web/components apps/web/lib packages/ui || exit
  done |
    awk '$1 == "blob" { print $2 }' |
    sort -u |
    GIT_NO_LAZY_FETCH=1 git cat-file --batch-check |
    awk '$2 == "missing" { print $1 }'
)"
if [[ -n "$missing" ]]; then
  printf '%s\n' "$missing" |
    git -c fetch.negotiationAlgorithm=noop fetch --no-tags --no-write-fetch-head \
      --no-auto-maintenance --no-recurse-submodules --filter=blob:none origin --stdin
fi
