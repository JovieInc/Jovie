#!/usr/bin/env bash
# Render the exact source head in the existing secret-free XCTest fixtures.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
expected_head="${PR_VISUAL_EXPECTED_HEAD_SHA:?An exact PR head is required}"
[[ "$expected_head" =~ ^[0-9a-f]{40}$ && "$(git rev-parse HEAD)" == "$expected_head" ]]

export JOVIE_IOS_SCREENSHOT_DIR="$PWD/pr-visual-ios-shell"
export JOVIE_IOS_RESULT_BUNDLE_PATH="$PWD/.build/ios-shell-visual/results.xcresult"
export JOVIE_IOS_RESET_SIMULATOR=0
export JOVIE_IOS_XCODEBUILD_TIMEOUT_SECONDS=1200
export JOVIE_IOS_XCODEBUILD_FINALIZATION_TIMEOUT_SECONDS=90
# Require a fresh directory so an earlier capture cannot satisfy this run.
mkdir "$JOVIE_IOS_SCREENSHOT_DIR"
mkdir -p "$(dirname "$JOVIE_IOS_RESULT_BUNDLE_PATH")"
bash apps/ios/scripts/run-xcodebuild.sh test \
  -derivedDataPath .build/ios-shell-visual \
  -parallel-testing-enabled NO \
  -only-testing:JovieUITests/JovieUITests/testRootSurfacesOpenOnMainAndSwipeToBothPanes \
  -only-testing:JovieUITests/JovieUITests/testInboxLaunchShowsPreviewActions \
  -only-testing:JovieUITests/JovieUITests/testMerchCarouselHorizontalScrollDoesNotOpenShellRails

screens=(inbox-preview shell-merch-carousel)
for surface in home work identity audience; do
  for pane in main sidebar rail; do
    screens+=("shell-$surface-$pane")
  done
done
for screen in "${screens[@]}"; do
  image="$JOVIE_IOS_SCREENSHOT_DIR/$screen.png"
  if [[ ! -s "$image" || "$(file -b "$image")" != 'PNG image data,'* ]]; then
    echo "::error::Missing or invalid iOS screenshot: $screen.png" >&2
    exit 1
  fi
done
printf '{"head_sha":"%s","screenshot_count":%s}\n' "$expected_head" "${#screens[@]}" > "$JOVIE_IOS_SCREENSHOT_DIR/manifest.json"
