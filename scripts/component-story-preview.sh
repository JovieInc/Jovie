#!/usr/bin/env bash
set -euo pipefail
bundle="$RUNNER_TEMP/evidence-preview"
archive="$RUNNER_TEMP/evidence-preview.tar.gz"

case "${1:-}" in
  build)
    budget=$((PLAN_STARTED + 8 * 60 - $(date +%s)))
    if [ "$budget" -gt 180 ]; then budget=180; fi
    if [ "$budget" -lt 45 ] ||
      ! NODE_ENV=development timeout --kill-after=5s "$budget" \
        pnpm --dir apps/web exec storybook build -o "$bundle" --quiet ||
      ! node scripts/lib/component-story-static.mjs check-index \
        "$RUNNER_TEMP/story-plan/index.json" "$bundle/index.json" ||
      [ -n "$(find "$bundle" ! -type f ! -type d -print -quit)" ] ||
      ! timeout --kill-after=5s 35s tar -czf "$archive" -C "$bundle" . ||
      [ "$(stat -c %s "$archive")" -gt $((128 * 1024 * 1024)) ]; then
      echo "::warning::Static Storybook unavailable within budget; use dev preview"
      exit 0
    fi
    echo "name=static-evidence-preview-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT" >> "$GITHUB_OUTPUT"
    echo "Shared Storybook preview: $(stat -c %s "$archive") bytes." >> "$GITHUB_STEP_SUMMARY"
    ;;
  serve)
    if [ -n "${STORY_PREVIEW_ARTIFACT:-}" ]; then
      mkdir -p "$bundle"
      tar -xzf "$archive" -C "$bundle"
      node scripts/lib/component-story-static.mjs check-index \
        "$RUNNER_TEMP/story-plan/index.json" "$bundle/index.json"
      nohup node scripts/lib/component-story-static.mjs serve "$bundle" 6006 \
        > "$RUNNER_TEMP/storybook-dev.log" 2>&1 &
    else
      nohup pnpm --dir apps/web exec storybook dev -p 6006 --no-open \
        > "$RUNNER_TEMP/storybook-dev.log" 2>&1 &
    fi
    echo "STORYBOOK_PID=$!" >> "$GITHUB_ENV"
    ;;
  *)
    echo "Expected build or serve" >&2
    exit 2
    ;;
esac
