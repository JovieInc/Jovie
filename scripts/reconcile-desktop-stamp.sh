#!/usr/bin/env bash
set -euo pipefail

release_sha="$1"
stamp_base="$2"

# Keep the stamp rooted at the certified generation. Import main's current
# source as a second parent, without changing the generation that was certified.
test "$(git rev-parse HEAD^)" = "$release_sha"
git merge-base --is-ancestor "$release_sha" "$stamp_base"
if [ "$stamp_base" != "$release_sha" ]; then
  git merge --no-ff --no-edit "$stamp_base"
  if ! git diff --quiet HEAD^1 HEAD -- CHANGELOG.md; then
    echo "Main changed the certified changelog; defer to the next certified generation." >&2
    exit 1
  fi
fi
