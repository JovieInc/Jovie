#!/usr/bin/env bash
set -euo pipefail
# Picture check: build main beside the change, so the two can be rendered side
# by side. Expects the change's build in apps/web/.next/standalone and puts it
# back there; main's build ends up beside it in apps/web/.next/picture-before,
# because outside the repository its image library does not resolve and product
# pictures come out at another quality. The change stays checked out afterwards.
# The workflow fetches main first, through the retrying fetch. Uses the same
# build env as the change's build.
# One function, so bash has read all of it before the checkout swaps this file.
build_before() {
  BASE_SHA="$PICTURE_CHECK_BASE_SHA"
  [[ "$BASE_SHA" =~ ^[0-9a-f]{40}$ ]] || {
    echo "::error::PICTURE_CHECK_BASE_SHA must name the main commit to compare with."
    exit 1
  }
  git cat-file -e "$BASE_SHA^{commit}"
  test -f apps/web/.next/standalone/apps/web/server.js
  HEAD_NOW="$(git rev-parse --verify 'HEAD^{commit}')"
  AFTER="$RUNNER_TEMP/picture-after"
  BUILT="$RUNNER_TEMP/picture-before"
  BEFORE=apps/web/.next/picture-before
  rm -rf "$AFTER" "$BUILT" "$BEFORE"
  mv apps/web/.next/standalone "$AFTER"

  # Turbo and the LFS pull can touch tracked files; the build output is ignored.
  git checkout --force --quiet --detach "$BASE_SHA"
  pnpm install --frozen-lockfile --prefer-offline
  git lfs pull --include 'apps/web/screenshot-catalog/current/*.png,apps/web/public/**'
  pnpm turbo build --filter=@jovie/web
  test -f apps/web/.next/standalone/apps/web/server.js
  mv apps/web/.next/standalone "$BUILT"

  git checkout --force --quiet --detach "$HEAD_NOW"
  pnpm install --frozen-lockfile --prefer-offline
  mv "$AFTER" apps/web/.next/standalone
  mv "$BUILT" "$BEFORE"
  echo "Picture check: main $BASE_SHA is built in $BEFORE; the change $HEAD_NOW is back in place."
}
build_before
