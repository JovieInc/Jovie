#!/usr/bin/env bash
# Local Sentry Warden AI review (advisory gate-ladder rung).
#
# Warden is advisory in this repo: it must never be wired as a PR status
# check, branch-protection rule, or merge gate. (Cloud agents' pushes get the
# same review from the always-green agent-commit-review workflow.) If the CLI or its model
# credentials are missing, warn and let the commit/push proceed — a missing
# local tool must never be the only way to merge.
#
#   staged -> `warden --staged`  (pre-commit: review the staged diff;
#                                 off unless WARDEN_LOCAL_REVIEW is warn
#                                 or strict. Unset means off.)
#   branch -> `warden`           (pre-push: review the branch against main;
#                                 unchanged: off unless WARDEN_PUSH_REVIEW=on,
#                                 including when the commit hook is unset)
#
# Model: GLM 5.3 Flash through Vercel AI Gateway (warden.toml pins agent +
# auxiliary), paid from the team's prepaid Token Pass credit. The credential is
# a short-lived Vercel OIDC token that the hook fetches and refreshes through a
# signed-in Vercel CLI (scripts/hooks/warden-credentials.mjs), or
# WARDEN_AI_GATEWAY_API_KEY. Without one, a
# WARDEN_ANTHROPIC_API_KEY (never ANTHROPIC_API_KEY, which Claude Code itself
# would pick up) falls back to Claude Haiku 5.5, which is newer than Warden's
# built-in pi catalog, so pi also gets scripts/hooks/warden-pi-models.json.
#
# A free first pass skips ordinary docs, lockfiles and assets; executable,
# instruction, configuration and test changes are conservatively reviewed.
#
# Knobs:
#   WARDEN_LOCAL_REVIEW    off (default, including unset) | warn | strict
#   WARDEN_PUSH_REVIEW     off (default) | on  (also review the branch pre-push)
#   WARDEN_TRIAGE          on (default)  | off (review every diff)
#   WARDEN_TIMEOUT_SECONDS 180 (default; 0 disables)
set -uo pipefail
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# CI never runs or records a local AI review. Node owns the portable timeout.
if [ -n "${CI:-}" ]; then exit 0; fi
if ! command -v node >/dev/null 2>&1; then
  echo "[warden] Node unavailable; local AI review unavailable (advisory)." >&2
  exit 0
fi
exec node "${script_dir}/warden-local-review.mjs" "${1:-}"
