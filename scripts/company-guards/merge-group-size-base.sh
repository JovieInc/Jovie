#!/usr/bin/env bash
set -euo pipefail

head_sha="$(git rev-parse HEAD)"
protected_ref=refs/remotes/origin/main
if [[ "${1:-}" != --skip-fetch ]]; then
  timeout 90s git fetch --no-tags --depth=64 --filter=blob:none origin \
    "+refs/heads/main:$protected_ref" "$head_sha"
fi
git merge-base "$protected_ref" "$head_sha"
