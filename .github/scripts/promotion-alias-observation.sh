#!/usr/bin/env bash

production_alias_lease_script="${PRODUCTION_ALIAS_LEASE_POLICY_ROOT:-.}/.github/scripts/production-alias-lease.mjs"

publish_predecessor() {
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    printf 'previous_production_deployment_id=%s\n' "$previous_id" >> "$GITHUB_OUTPUT"
    previous_sha="$(jq -r '.meta.githubCommitSha // .gitSource.sha // ""' <<<"$previous_deployment_json")"
    if [[ "$previous_sha" =~ ^[0-9a-f]{40}$ ]]; then
      printf 'previous_production_sha=%s\n' "$previous_sha" >> "$GITHUB_OUTPUT"
    fi
  fi
}

confirm_predecessor_lease() {
  [[ -n "${PRODUCTION_ALIAS_LEASE_PATH:-}" ]] || return 0
  export EXPECTED_COMMIT_SHA="$expected_main_sha" EXPECTED_PRODUCTION_DEPLOYMENT_ID="$deploy_id"
  if ! OBSERVED_PRODUCTION_DEPLOYMENT_ID="$previous_id" node "$production_alias_lease_script" check-previous; then
    echo "::warning::Could not confirm the leased predecessor immediately before promotion."
    [[ "${PRODUCTION_ALIAS_LEASE_ENFORCE:-}" != true ]] || exit 1
  fi
}

observe_rollout_alias() {
  [[ -n "${PRODUCTION_ALIAS_LEASE_PATH:-}" ]] || return 0
  OBSERVED_PRODUCTION_DEPLOYMENT_ID="$1" node "$production_alias_lease_script" observe ||
    [[ "${PRODUCTION_ALIAS_LEASE_ENFORCE:-}" != true ]]
}

observe_rollout_transition() {
  [[ "$1" == "$deploy_id" || "$1" == "$previous_id" ]] || observe_rollout_alias "$1"
}

check_cleanup_alias() {
  [[ "${PRODUCTION_ALIAS_LEASE_ENFORCE:-}" == true ]] || return 0
  local current
  current="$(inspect_current)" || return 1
  observe_rollout_alias "$(jq -r '.id' <<<"$current")"
}
