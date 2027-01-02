#!/usr/bin/env bash
# Sourced by both agent launchers. Leave configured and desktop sessions alone.
jovie_emulate_cloud_dev() {
  [[ -z "${DOPPLER_TOKEN:-}" && -z "${DOPPLER_CONFIG:-}" ]] || return 1
  [[ "${JOVIE_CODEX_SECRET_FREE:-}" == 1 || -n "${CODEX_CAAS_SESSION_ID:-}" ||
     -n "${CODEX_ENVIRONMENT_ID:-}" || "${CLAUDE_CODE_REMOTE:-}" == true ]] || return 1
  if command -v doppler >/dev/null && doppler configure get token --plain >/dev/null 2>&1; then
    return 1
  fi
  return 0
}
