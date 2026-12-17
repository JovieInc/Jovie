#!/bin/bash
# Shared input/decision helpers for Claude Code PreToolUse guards (JOV-6613).
#
# Claude Code writes the hook event as JSON on stdin and never sets
# $TOOL_INPUT. Only exit status 2 blocks a tool call; any other nonzero
# status is a non-blocking "hook failed" notice. File tools send absolute
# file_path values, so guards compare repo-relative paths.
#
# These guards are advisory agent ergonomics, not a security boundary:
# CI, branch protection and server-side controls stay authoritative.

hook_input="$(cat)"

hook_parse_failed() {
  printf 'hook input could not be parsed: %s\n' "$1" >&2
  exit 1
}

if [ -z "$hook_input" ]; then
  hook_parse_failed "stdin is empty"
fi

if [ -n "$hook_input" ]; then
  if command -v jq >/dev/null 2>&1; then
    printf '%s' "$hook_input" | jq -e 'type == "object"' >/dev/null 2>&1 \
      || hook_parse_failed "stdin is not a JSON object"
  elif command -v node >/dev/null 2>&1; then
    printf '%s' "$hook_input" | node -e '
      const v = JSON.parse(require("fs").readFileSync(0, "utf8"));
      if (!v || typeof v !== "object" || Array.isArray(v)) process.exit(1);
    ' >/dev/null 2>&1 || hook_parse_failed "stdin is not a JSON object"
  else
    hook_parse_failed "neither jq nor node is available"
  fi
fi

# hook_field FIELD: print a top-level string field of tool_input, or nothing.
hook_field() {
  [ -n "$hook_input" ] || return 0
  if command -v jq >/dev/null 2>&1; then
    printf '%s' "$hook_input" | jq -r --arg f "$1" \
      '.tool_input[$f] // empty | if type == "string" then . else empty end'
  else
    printf '%s' "$hook_input" | node -e '
      const v = JSON.parse(require("fs").readFileSync(0, "utf8"))?.tool_input?.[process.argv[1]];
      if (typeof v === "string") process.stdout.write(v);
    ' "$1"
  fi
}

# hook_event_string FIELD: print a top-level string field of the event, or nothing.
hook_event_string() {
  [ -n "$hook_input" ] || return 0
  if command -v jq >/dev/null 2>&1; then
    printf '%s' "$hook_input" | jq -r --arg f "$1" '.[$f] // empty | if type == "string" then . else empty end'
  else
    printf '%s' "$hook_input" | node -e '
      const v = JSON.parse(require("fs").readFileSync(0, "utf8"))?.[process.argv[1]];
      if (typeof v === "string") process.stdout.write(v);
    ' "$1"
  fi
}

hook_tool_name() { hook_event_string tool_name; }

# hook_is_file_write_tool: true for Claude Code file-modifying tools.
hook_is_file_write_tool() {
  case "$(hook_tool_name)" in
    Write|Edit|MultiEdit) return 0 ;;
    *) return 1 ;;
  esac
}

# hook_require_string FIELD: fail visibly unless tool_input[FIELD] is a string.
hook_require_string() {
  local ok
  if command -v jq >/dev/null 2>&1; then
    ok="$(printf '%s' "$hook_input" | jq -r --arg f "$1" '.tool_input[$f] | type == "string"')"
  else
    ok="$(printf '%s' "$hook_input" | node -e '
      const v = JSON.parse(require("fs").readFileSync(0, "utf8"))?.tool_input?.[process.argv[1]];
      process.stdout.write(String(typeof v === "string"));
    ' "$1")"
  fi
  [ "$ok" = "true" ] || hook_parse_failed "tool_input.$1 is missing or not a string"
}

# hook_new_content: text the pending Write/Edit/MultiEdit call would add.
hook_new_content() {
  [ -n "$hook_input" ] || return 0
  if command -v jq >/dev/null 2>&1; then
    printf '%s' "$hook_input" | jq -r '
      .tool_input as $t
      | [$t.content, $t.new_string, ($t.edits // [] | .[]? | .new_string)]
      | map(select(type == "string")) | join("\n")'
  else
    printf '%s' "$hook_input" | node -e '
      const t = JSON.parse(require("fs").readFileSync(0, "utf8"))?.tool_input ?? {};
      const parts = [t.content, t.new_string, ...(Array.isArray(t.edits) ? t.edits.map(e => e?.new_string) : [])];
      process.stdout.write(parts.filter(p => typeof p === "string").join("\n"));
    '
  fi
}

# hook_old_content: text the pending Edit/MultiEdit call would replace.
hook_old_content() {
  [ -n "$hook_input" ] || return 0
  if command -v jq >/dev/null 2>&1; then
    printf '%s' "$hook_input" | jq -r '
      .tool_input as $t
      | [$t.old_string, ($t.edits // [] | .[]? | .old_string)]
      | map(select(type == "string")) | join("\n")'
  else
    printf '%s' "$hook_input" | node -e '
      const t = JSON.parse(require("fs").readFileSync(0, "utf8"))?.tool_input ?? {};
      const parts = [t.old_string, ...(Array.isArray(t.edits) ? t.edits.map(e => e?.old_string) : [])];
      process.stdout.write(parts.filter(p => typeof p === "string").join("\n"));
    '
  fi
}

hook_repo_root() {
  if [ -n "${CLAUDE_PROJECT_DIR:-}" ]; then
    printf '%s' "${CLAUDE_PROJECT_DIR%/}"
  else
    git rev-parse --show-toplevel 2>/dev/null || pwd
  fi
}

# hook_rel_path PATH: repo-relative form of an absolute path inside the repo.
hook_rel_path() {
  local path="$1" root
  root="$(hook_repo_root)"
  case "$path" in
    "$root"/*) path="${path#"$root"/}" ;;
    /*)
      local real_root
      real_root="$(cd "$root" 2>/dev/null && pwd -P)"
      if [ -n "$real_root" ]; then
        case "$path" in "$real_root"/*) path="${path#"$real_root"/}" ;; esac
      fi
      ;;
  esac
  printf '%s' "$path"
}

# hook_block LINE...: deny the pending tool call with the lines as the reason.
hook_block() {
  printf '%s\n' "$@" >&2
  exit 2
}
