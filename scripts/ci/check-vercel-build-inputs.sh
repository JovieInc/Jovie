#!/usr/bin/env bash
set -euo pipefail
manifest=scripts/ci/vercel-build-inputs.txt
mapfile -t inputs < "$manifest"
if git diff --quiet "$BASE_SHA" HEAD -- "$manifest" "$0" "${inputs[@]}"; then
  exit 0
else
  test "$?" = 1
fi
pnpm --filter @jovie/web exec vitest run --config=vitest.config.fast.mts \
  --maxWorkers=1 --passWithNoTests=false \
  scripts/vercel-build-source-closure.test.mjs tests/unit/ci/sync-standalone-assets.test.ts
