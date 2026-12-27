#!/usr/bin/env bash
# One eighth of the screen tests with each runner on this same machine, order rotated by round.
set -uo pipefail
shard=$1; round=$2; root=$GITHUB_WORKSPACE; fw=$RUNNER_TEMP/fw/node_modules/@playwright/test
a=$(readlink -f "$root/node_modules/@playwright/test"); b=$(readlink -f "$root/apps/web/node_modules/@playwright/test")
use() { rm -rf "$root/node_modules/@playwright/test" "$root/apps/web/node_modules/@playwright/test"; ln -s "$1" "$root/node_modules/@playwright/test"; ln -s "$2" "$root/apps/web/node_modules/@playwright/test"; }
cd "$root/apps/web"
node "$root/trial/serve.mjs" "$RUNNER_TEMP/sb" 6006 & sleep 2
tools=(playwright strict default); order=()
turn=$round; [ "$round" = faults ] && turn=1
for i in 0 1 2; do order+=("${tools[$(( (i + turn - 1) % 3 ))]}"); done
[ "$round" = 1 ] && order+=(blood)
for tool in "${order[@]}"; do
  out="$RUNNER_TEMP/out/$tool"; mkdir -p "$out"; unset FLASHWRIGHT_ISOLATION
  if [ "$tool" = playwright ] || [ "$tool" = blood ]; then use "$a" "$b"; else use "$fw" "$fw"; fi
  if [ "$tool" = strict ]; then export FLASHWRIGHT_ISOLATION=strict; fi
  export NODE_OPTIONS=
  node "$root/trial/mem.mjs" 'chrom|headless_shell|blood' "$out/mem.json" & mem=$!
  node node_modules/@playwright/test/cli.js --version > "$out/version"
  if [ "$tool" = blood ]; then
    "$RUNNER_TEMP/bb/node_modules/.bin/blood-browser" serve --cdp --port 9222 > "$out/server.log" 2>&1 & sleep 3
    export BLOOD_CDP=http://127.0.0.1:9222 NODE_OPTIONS="--require $root/trial/blood-launch.cjs"
  fi
  s=$(date +%s%3N)
  PLAYWRIGHT_JSON_OUTPUT_NAME="$out/report.json" node node_modules/@playwright/test/cli.js test --config=playwright.config.storybook.ts \
    --project=chromium --workers=2 --retries=0 --timeout=45000 --shard="$shard/8" --global-timeout=600000 --reporter=json || true
  echo $(( $(date +%s%3N) - s )) > "$out/ms"; kill $mem
  export NODE_OPTIONS=
  node "$root/trial/line.mjs" "$out" "$tool" || true
done
