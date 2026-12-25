#!/usr/bin/env bash
# Use the repository’s loopback-only synthetic auth environment.
set -euo pipefail
cd "$(dirname "$0")/.."
export PORT=3157 DATABASE_URL=postgresql://127.0.0.1:1/noop VERCEL_ENV=development
export NEXT_PUBLIC_APP_URL="http://127.0.0.1:$PORT"
export BETTER_AUTH_URL="$NEXT_PUBLIC_APP_URL" NEXT_PUBLIC_BETTER_AUTH_URL="$NEXT_PUBLIC_APP_URL"
export NEXT_PUBLIC_E2E_MODE=1 NEXT_PUBLIC_AUTH_PROXY_DISABLED=1 NEXT_PUBLIC_AUTH_MOCK=1
export E2E_USE_TEST_AUTH_BYPASS=1 E2E_VISUAL_CAPTURE_SYNTHETIC_AUTH=1 E2E_TEST_AUTH_PERSONA=creator-ready
export NEXT_TELEMETRY_DISABLED=1 NEXT_DISABLE_TOOLBAR=1
log=$(mktemp)
node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port "$PORT" >"$log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true; rm -f "$log"' EXIT
for attempt in {1..90}; do
  kill -0 "$server" || { tail -30 "$log"; exit 1; }
  if (echo >/dev/tcp/127.0.0.1/"$PORT") 2>/dev/null; then
    node_modules/.bin/tsx scripts/pending-dashboard.ts || { tail -30 "$log"; exit 1; }
    exit 0
  fi
  sleep 1
done
echo "Dashboard server did not start" >&2
exit 1
