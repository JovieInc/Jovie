#!/usr/bin/env bash
# Rae (Hermes) on Gem: one supervised gateway and one health watcher (JOV-17773).
#
#   scripts/rae-gem/rae-gem.sh start     start both loops if they are not running
#   scripts/rae-gem/rae-gem.sh stop      stop both loops and the gateway
#   scripts/rae-gem/rae-gem.sh status    one JSON line
#   scripts/rae-gem/rae-gem.sh loop <gateway|health>   (internal) the restart loop
#
# Gem's container has no systemd user session, cron or Docker socket, so each
# loop holds an flock and restarts its child with backoff. The flock makes a
# second start a no-op, so there is never a second dispatcher on the board.
# A host restart kills both loops; the hosted dead-man (gem:rae-kanban-health
# in canon/automation-registry.jsonl) then fires within an hour and its owner
# runs `start`.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="${JOVIE_REPO:-$(cd "$SCRIPT_DIR/../.." && pwd)}"
HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
HERMES="${HERMES_BIN:-$HOME/.local/bin/hermes}"
STATE="${RAE_GEM_STATE:-$HERMES_HOME/rae-gem}"
LOGS="$HERMES_HOME/logs"
NODE_BIN="${NODE_BIN:-$(command -v node)}"
export PATH="$HOME/.local/bin:$(dirname "$NODE_BIN"):$PATH"

mkdir -p "$STATE" "$LOGS"

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >>"$LOGS/rae-gem-supervisor.log"; }

held() {
  # True when another process holds the loop's lock.
  local lock="$STATE/$1.lock"
  [ -e "$lock" ] || return 1
  ! flock -n "$lock" true
}

run_child() {
  case "$1" in
    gateway)
      "$HERMES" gateway run --external-supervisor --replace >>"$LOGS/gateway.log" 2>&1 &
      ;;
    health)
      (cd "$REPO" && doppler run --project jovie-web --config dev -- \
        "$NODE_BIN" scripts/rae-gem/rae-kanban-health.mjs watch) >>"$LOGS/rae-kanban-health.log" 2>&1 &
      ;;
    *) echo "unknown loop: $1" >&2; exit 64 ;;
  esac
  echo $! >"$STATE/$1.pid"
}

loop() {
  local name="$1" delay=5 started rc
  exec 9>"$STATE/$name.lock"
  flock -n 9 || { log "$name: already supervised"; exit 0; }
  echo $$ >"$STATE/$name-loop.pid"
  trap 'kill "$(cat "$STATE/$name.pid" 2>/dev/null)" 2>/dev/null || true; rm -f "$STATE/$name.pid"; exit 0' TERM INT
  while true; do
    started=$(date +%s)
    log "$name: starting"
    run_child "$name"
    rc=0
    wait "$(cat "$STATE/$name.pid")" || rc=$?
    rm -f "$STATE/$name.pid"
    log "$name: exited rc=$rc"
    if [ $(( $(date +%s) - started )) -ge 600 ]; then delay=5; fi
    sleep "$delay"
    delay=$(( delay * 2 > 300 ? 300 : delay * 2 ))
  done
}

start() {
  for name in gateway health; do
    if held "$name"; then
      echo "$name: running"
    else
      setsid "$0" loop "$name" </dev/null >/dev/null 2>&1 &
      echo "$name: started"
    fi
  done
}

stop() {
  for name in health gateway; do
    if [ -f "$STATE/$name-loop.pid" ]; then
      kill "$(cat "$STATE/$name-loop.pid")" 2>/dev/null || true
      rm -f "$STATE/$name-loop.pid"
    fi
  done
  log "stopped by rae-gem.sh stop"
}

status() {
  local gw=false hc=false hb
  held gateway && gw=true
  held health && hc=true
  hb=$(tr -d '\n' <"$STATE/heartbeat.json" 2>/dev/null || true)
  printf '{"gatewayLoop":%s,"healthLoop":%s,"heartbeat":%s}\n' "$gw" "$hc" "${hb:-null}"
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  status) status ;;
  loop) loop "${2:?loop name}" ;;
  *) echo "usage: $0 start|stop|status" >&2; exit 64 ;;
esac
