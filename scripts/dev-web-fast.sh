#!/usr/bin/env bash
# Fast local web dev entrypoint with Vercel Development variables and stable auth bypass defaults.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# Only the default pnpm dev command changes in cloud sessions. Explicit
# dev:web:fast runs still use the configured environment and eval filters.
source "$REPO_ROOT/scripts/dev-cloud.sh"
if [[ "${npm_lifecycle_event:-}" == dev ]] && jovie_emulate_cloud_dev; then
  cd "$REPO_ROOT"
  exec pnpm dev:emulate
fi

PORT="${PORT:-3100}"
LOG_FILE="${TMPDIR:-/tmp}/jovie-dev-web-fast-$$.log"
WARM_ROUTES="${JOVIE_DEV_WARM_ROUTES:-/ /app /api/health/build-info}"

set +e
node - "$PORT" <<'NODE'
const net = require('node:net');
const port = Number(process.argv[2]);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  process.exit(2);
}

const server = net.createServer();
server.once('error', error => {
  process.exit(error.code === 'EADDRINUSE' ? 42 : 1);
});
server.once('listening', () => {
  server.close(() => process.exit(0));
});
server.listen(port);
NODE
PORT_STATUS=$?
set -e

if [ "$PORT_STATUS" -eq 42 ]; then
  echo "Port $PORT is already in use. Stop that server, run: pnpm run dev:cleanup, or use PORT=$((PORT + 1)) pnpm dev" >&2
  exit 1
fi
if [ "$PORT_STATUS" -ne 0 ]; then
  echo "Unable to verify whether port $PORT is available. Check PORT and try again." >&2
  exit 1
fi

cd "$REPO_ROOT"

cleanup() {
  if [ -n "${DEV_PID:-}" ]; then
    kill "$DEV_PID" >/dev/null 2>&1 || true
    wait "$DEV_PID" >/dev/null 2>&1 || true
  fi
  if [ -n "${TAIL_PID:-}" ]; then
    kill "$TAIL_PID" >/dev/null 2>&1 || true
    wait "$TAIL_PID" >/dev/null 2>&1 || true
  fi
  rm -f "$LOG_FILE"
}
trap cleanup EXIT INT TERM

# Vercel env run preserves inherited variables, including loopback Redis.
HAS_LOCAL_REDIS=0
if node -e '
const raw = process.env.REDIS_URL || "";
try {
  const parsed = new URL(raw);
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  const local =
    (parsed.protocol === "redis:" || parsed.protocol === "rediss:") &&
    (host === "localhost" || host === "127.0.0.1" || host === "::1");
  if (local) process.exit(0);
} catch {}
process.exit(1);
'; then
  HAS_LOCAL_REDIS=1
fi

ENV_UNSET_ARGS=()
ALLOW_PROD_UPSTASH=0
case "${JOVIE_ALLOW_PRODUCTION_UPSTASH:-}" in
  1|true) ALLOW_PROD_UPSTASH=1 ;;
esac

if [ "$ALLOW_PROD_UPSTASH" != "1" ] || [ "${JOVIE_DISABLE_REDIS_FOR_EVALS:-0}" = "1" ]; then
  ENV_UNSET_ARGS+=(-u UPSTASH_REDIS_REST_URL -u UPSTASH_REDIS_REST_TOKEN)
  if [ "${JOVIE_DISABLE_REDIS_FOR_EVALS:-0}" = "1" ]; then
    echo "Starting dev server with Redis env disabled for isolated evals" >&2
  elif [ "$HAS_LOCAL_REDIS" = "1" ]; then
    echo "Starting dev server with loopback Redis. Production Upstash credentials are unset." >&2
  else
    echo "Starting dev server with the in-memory rate limiter and cache. Production Upstash credentials are unset." >&2
  fi
else
  echo "JOVIE_ALLOW_PRODUCTION_UPSTASH is set. Dev server may use production Upstash." >&2
fi
if [ "${JOVIE_DISABLE_MODEL_KEYS_FOR_EVALS:-0}" = "1" ]; then
  ENV_UNSET_ARGS+=(
    -u AI_GATEWAY_API_KEY
    -u VERCEL_OIDC_TOKEN
    -u OPENAI_API_KEY
    -u ANTHROPIC_API_KEY
    -u XAI_API_KEY
  )
  echo "Starting dev server with model provider env disabled for isolated evals" >&2
fi

DEV_ENV_ARGS=(
  E2E_USE_TEST_AUTH_BYPASS="${E2E_USE_TEST_AUTH_BYPASS:-1}"
  NEXT_PUBLIC_AUTH_MOCK="${NEXT_PUBLIC_AUTH_MOCK:-1}"
  NEXT_PUBLIC_AUTH_PROXY_DISABLED="${NEXT_PUBLIC_AUTH_PROXY_DISABLED:-1}"
  NEXT_DISABLE_TOOLBAR="${NEXT_DISABLE_TOOLBAR:-1}"
  JOVIE_ENABLE_LOCAL_SENTRY="${JOVIE_ENABLE_LOCAL_SENTRY:-0}"
  PORT="$PORT"
  pnpm --filter @jovie/web run dev:fast
)

# JOV-2741: macOS ships Bash 3.2; with `set -u`, expanding an empty ENV_UNSET_ARGS
# array makes `env` fail before the dev server starts. Only pass -u flags when
# the array is non-empty.
if [ "${#ENV_UNSET_ARGS[@]}" -gt 0 ]; then
  vercel env run --environment=development -- env \
    "${ENV_UNSET_ARGS[@]}" \
    "${DEV_ENV_ARGS[@]}" >"$LOG_FILE" 2>&1 &
else
  vercel env run --environment=development -- env \
    "${DEV_ENV_ARGS[@]}" >"$LOG_FILE" 2>&1 &
fi
DEV_PID=$!

tail -f "$LOG_FILE" &
TAIL_PID=$!

DEADLINE=$(( $(date +%s) + ${JOVIE_DEV_READY_TIMEOUT:-120} ))
while [ "$(date +%s)" -lt "$DEADLINE" ]; do
  if ! kill -0 "$DEV_PID" >/dev/null 2>&1; then
    wait "$DEV_PID"
    exit $?
  fi

  if grep -qiE "(Ready in|Local:)" "$LOG_FILE" 2>/dev/null; then
    break
  fi

  sleep 0.25
done

if ! grep -qiE "(Ready in|Local:)" "$LOG_FILE" 2>/dev/null; then
  echo "Timed out waiting for dev server readiness on port $PORT" >&2
  exit 1
fi

echo ""
echo "Prewarming local routes: $WARM_ROUTES"
for route in $WARM_ROUTES; do
  curl -sS -o /dev/null "http://localhost:$PORT$route" || true
done
echo "Prewarm complete. Open http://localhost:$PORT"

wait "$DEV_PID"
