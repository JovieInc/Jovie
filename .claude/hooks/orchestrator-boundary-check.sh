#!/bin/bash
# Block non-coding orchestration profiles from editing product code.
#
# This hook is intentionally inert unless a launcher sets JOVIE_AGENT_PROFILE.
# Older launchers may still export HERMES_PROFILE. That name is a fallback,
# not a runtime to start.

# Input is Claude Code's JSON event on stdin; exit 2 blocks (lib/hook-input.sh).
. "$(dirname "${BASH_SOURCE[0]}")/lib/hook-input.sh" || {
  echo "hook library missing: .claude/hooks/lib/hook-input.sh" >&2
  exit 1
}
exec 1>&2

hook_is_file_write_tool || exit 0
hook_require_string file_path
file_path="$(hook_rel_path "$(hook_field file_path)")"

if [ -z "$file_path" ]; then
  exit 0
fi

profile="${JOVIE_AGENT_PROFILE:-${HERMES_PROFILE:-${HERMES_AGENT_PROFILE:-${CLAUDE_AGENT_ROLE:-${AGENT_PROFILE:-}}}}}"
profile="$(printf '%s' "$profile" | tr '[:upper:]' '[:lower:]')"

if [ -z "$profile" ]; then
  exit 0
fi

case "$profile" in
  default|chief|chief-of-staff|chief_of_staff|cfo|cfo-milan-v2|founder-os|code-orchestrator|orchestrator)
    ;;
  *)
    exit 0
    ;;
esac

case "$file_path" in
  apps/web/*|packages/*|drizzle/*|.github/workflows/*|proxy.ts|tailwind.config.ts|next.config.js|package.json|pnpm-lock.yaml|turbo.json)
    echo "BLOCKED: Non-coding profile cannot edit product or CI code"
    echo "Profile: $profile"
    echo "File: $file_path"
    echo ""
    echo "Chief of Staff, CFO, Founder OS, and Code Orchestrator profiles must create"
    echo "or update a HUD/delegation manifest and dispatch an authorized coder profile."
    echo ""
    echo "Required manifest fields:"
    echo "  hud_id, kpi, owner, runtime, model_route, worktree,"
    echo "  gstack_skills, gbrain_queries, hard_gates, expected_output, verification"
    exit 2
    ;;
esac

exit 0
