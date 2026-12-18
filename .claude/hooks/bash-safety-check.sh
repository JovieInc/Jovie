#!/bin/bash
# PreToolUse(Bash): block destructive or protected-branch shell commands.
# Input is Claude Code's JSON event on stdin; exit 2 blocks (lib/hook-input.sh).

. "$(dirname "${BASH_SOURCE[0]}")/lib/hook-input.sh" || {
  echo "hook library missing: .claude/hooks/lib/hook-input.sh" >&2
  exit 1
}

[ "$(hook_tool_name)" = "Bash" ] || exit 0
hook_require_string command
command="$(hook_field command)"

if [ -z "$command" ]; then
  exit 0
fi

# Start of a shell command segment: line start or after ; & | ( or a newline.
seg='(^|[;&|(]|\$\()[[:space:]]*(sudo[[:space:]]+)?'
# A main/master ref as its own token: "main", "+main", "HEAD:main", "refs/heads/main".
protected_ref='([[:space:]]|^)(\+?|[^[:space:]]*:)(refs/heads/)?(main|master)([[:space:]]|$)'

block_pattern() {
  hook_block \
    "BLOCKED: potentially destructive command ($1)" \
    "Command: $command" \
    "If this is intended, ask the user to run it manually."
}

# Protected branch force pushes and direct pushes (AGENTS.md).
while IFS= read -r segment; do
  if printf '%s' "$segment" | grep -qE '(^|[[:space:]])git([[:space:]]+-C[[:space:]]+[^[:space:]]+)?[[:space:]]+push([[:space:]]|$)' \
    && printf '%s' "$segment" | grep -qE "$protected_ref"; then
    if printf '%s' "$segment" | grep -qE '(^|[[:space:]])(--force|-f|--force-with-lease(=[^[:space:]]*)?)([[:space:]]|$)|[[:space:]]\+(refs/heads/)?(main|master)([[:space:]]|$)'; then
      block_pattern "force push to main/master"
    fi
    block_pattern "direct push to main/master; open a PR instead"
  fi
done <<EOF
$(printf '%s\n' "$command" | tr ';&|' '\n\n\n')
EOF

dangerous_patterns=(
  # Whole-filesystem, home or current-directory removal; deeper paths are allowed.
  "${seg}rm[[:space:]]+-[a-zA-Z]*r[a-zA-Z]*f?[a-zA-Z]*[[:space:]]+[\"']?(/|/\\*|~|~/|\\\$HOME|\\\${HOME}|\\\$HOME/|\\.|\\./|\\.\\.|\\.\\./)[\"']?([[:space:];&|)]|$)"
  # Package publishing.
  "${seg}(npm|pnpm|yarn)[[:space:]]+publish([[:space:]]|$)"
  # Raw block-device writes and filesystem creation.
  ">[[:space:]]*/dev/(sd|hd|nvme|disk|rdisk|mmcblk|xvd|vd)[a-z0-9]*"
  "${seg}dd[[:space:]]+([^;&|]*[[:space:]])?if="
  "${seg}mkfs(\\.[a-z0-9]+)?([[:space:]]|$)"
  "${seg}(shutdown|reboot|halt|poweroff)([[:space:]]|$)"
  "${seg}chmod[[:space:]]+-R[[:space:]]+777"
  "${seg}chown[[:space:]]+-R([[:space:]]|$)"
)

# Block checkout/switch in the primary Jovie shipper checkout (#12841).
# Agents must use isolated worktrees; hijacking ~/Jovie silently runs stale
# dispatcher code while agent worktrees still fetch origin/main.
primary_repo="${HERMES_JOVIE_REPO:-}"
if [ -z "$primary_repo" ]; then
  for candidate in "${HOME}/Jovie" "${HOME}/jovie"; do
    if [ -d "$candidate/.git" ]; then
      primary_repo="$candidate"
      break
    fi
  done
fi
if [ -n "$primary_repo" ]; then
  if echo "$command" | grep -qE '(^|[;&|[:space:]])(git([[:space:]]+-C[[:space:]]+[^[:space:]]+)?[[:space:]]+(checkout|switch)|gh pr checkout)([[:space:]]|$)'; then
    if echo "$command" | grep -qF "$primary_repo" \
      || echo "$command" | grep -qE '(^|[[:space:]])~/Jovie([[:space:]/]|$)' \
      || echo "$command" | grep -qE "git -C[[:space:]]+['\"]?${primary_repo}"; then
      hook_block \
        "BLOCKED: git checkout/switch in primary Jovie repo ($primary_repo)" \
        "Use an isolated worktree for branch work. Hijacking the shipper checkout runs stale dispatcher code." \
        "Command: $command"
    fi
    if echo "$command" | grep -qE '(^|[[:space:]])(git checkout|git switch)([[:space:]]|$)'; then
      session_cwd="$(hook_event_string cwd)"
      session_cwd="${session_cwd:-$(pwd -P 2>/dev/null)}"
      if [ "$(cd "$session_cwd" 2>/dev/null && pwd -P)" = "$(cd "$primary_repo" 2>/dev/null && pwd -P)" ]; then
        hook_block \
          "BLOCKED: git checkout/switch while cwd is primary Jovie repo ($primary_repo)" \
          "Use an isolated worktree for branch work." \
          "Command: $command"
      fi
    fi
  fi
fi

for pattern in "${dangerous_patterns[@]}"; do
  if printf '%s\n' "$command" | grep -qE -- "$pattern"; then
    block_pattern "$pattern"
  fi
done

# Warn about potentially risky commands (but don't block)
risky_patterns=(
  "rm -rf"
  "git push --force"
  "git push -f"
  "DROP TABLE"
  "DROP DATABASE"
  "DELETE FROM.*WHERE"
)

for pattern in "${risky_patterns[@]}"; do
  if echo "$command" | grep -qE "$pattern"; then
    echo "WARNING: Potentially risky command detected"
    echo "Pattern: $pattern"
    echo "Command: $command"
  fi
done

exit 0
