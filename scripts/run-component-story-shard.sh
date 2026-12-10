#!/usr/bin/env bash
set -euo pipefail
: "${STORYBOOK_PID:?Storybook dev server was not started}"
trap 'kill "$STORYBOOK_PID" 2>/dev/null || true
  echo "::group::Storybook dev server log"
  cat "$RUNNER_TEMP/storybook-dev.log" 2>/dev/null || true
  echo "::endgroup::"' EXIT

for ((attempt = 1; attempt <= 150; attempt++)); do
  kill -0 "$STORYBOOK_PID" 2>/dev/null || {
    echo "::error::Storybook dev server died"
    exit 1
  }
  if curl -sf http://localhost:6006/index.json >/dev/null 2>&1; then
    status=0
    node scripts/component-story-evidence.mjs \
      --base-url http://localhost:6006 \
      --index "$RUNNER_TEMP/story-plan/index.json" \
      --shard-plan "$RUNNER_TEMP/story-plan/shards.json" \
      --reuse-dir "$RUNNER_TEMP/story-plan/prior" \
      --deadline-ms "$STORY_CAPTURE_DEADLINE" \
      --shard "$SHARD/$SHARDS" \
      --out-dir "$RUNNER_TEMP/story-shard" || status=$?
    case "$status" in
      0) ;;
      75) echo "incomplete=true" >> "$GITHUB_OUTPUT" ;;
      *) exit "$status" ;;
    esac
    printf '"%s-%s"\n' "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" \
      > "$RUNNER_TEMP/story-shard/attempt.json"
    exit 0
  fi
  sleep 2
done
echo "::error::Storybook dev server failed to start within 300s"
exit 1
