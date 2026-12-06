#!/usr/bin/env bash
set -euo pipefail
[[ "$HEAD_SHA" =~ ^[0-9a-f]{40}$ ]]
test "$(git rev-parse HEAD)" = "$HEAD_SHA"
bash apps/ios/scripts/run-xcodebuild.sh test \
  -only-testing:JovieUITests/JovieUITests/testEveryRootOpensBothPanesFromMidScreen \
  -only-testing:JovieUITests/JovieUITests/testLibraryAssetTapOpensDedicatedItemScreen
for root in home work identity audience inbox calendar; do
  for pane in main sidebar rail; do
    screenshot="$JOVIE_IOS_SCREENSHOT_DIR/shell-$root-$pane.png"
    if [[ ! -s "$screenshot" ]]; then
      echo "::error::Missing iOS shell screenshot: $screenshot"
      exit 1
    fi
  done
done
