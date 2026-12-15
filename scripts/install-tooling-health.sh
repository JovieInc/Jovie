#!/usr/bin/env bash
# Install the shared Mac ops tick. Codex remains opt-in.
# Re-run from a stable checkout after merge to repoint it. Host credentials are loaded at runtime.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE="${NODE_BIN:-}"
if [[ -z "$NODE" ]]; then
  TOOLING_NODE_DIR="$(bash "$ROOT/scripts/hooks/resolve-repo-node.sh")"
  if [[ -n "$TOOLING_NODE_DIR" ]]; then
    NODE="$TOOLING_NODE_DIR/node"
  else
    NODE="$(command -v node)"
  fi
fi
if [[ ! -x "$NODE" ]]; then
  echo "tooling-health Node executable not found: $NODE" >&2
  exit 1
fi
LABEL=co.jovie.ops-tick
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$HOME/.jovie/tooling-health" "$HOME/Library/LaunchAgents"
for old in co.jovie.tooling-health com.timwhite.codex-fast-reset-monitor; do
  if launchctl print "gui/$UID/$old" >/dev/null 2>&1 || [[ -f "$HOME/Library/LaunchAgents/$old.plist" ]]; then
    echo "Retire $old (bootout and archive its plist) before installing $LABEL" >&2
    exit 1
  fi
done
# watcher: trigger=local tools can hang silently; one due-time check for both jobs
# calls/day=288 local ticks, 0 network from dispatch; child budgets in automation-registry
# cost=0: local clock stop=bootout co.jovie.ops-tick breaker=two failures slow retries and notify once
cat >"$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>$LABEL</string>
<key>ProgramArguments</key><array><string>$NODE</string><string>$ROOT/scripts/hostops/ops-tick.mjs</string></array>
<key>StartInterval</key><integer>300</integer>
<key>RunAtLoad</key><true/>
<key>StandardOutPath</key><string>$HOME/.jovie/tooling-health/launchd.log</string>
<key>StandardErrorPath</key><string>$HOME/.jovie/tooling-health/launchd.log</string>
</dict></plist>
EOF
launchctl bootout "gui/$UID/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$UID" "$PLIST"
echo "installed $LABEL -> $ROOT"
