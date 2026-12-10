#!/usr/bin/env bash
# api-budget: github-app-core 48/hr - read one exact revocation name per release boundary and confirm its writer on a hit
set -euo pipefail
run="$1"
attempt="$2"
root="${PRODUCTION_ALIAS_LEASE_POLICY_ROOT:-$(dirname "$0")/../../..}"
budget=(node "$root/packages/api-client/cli.ts" gh --credential controller-alias-read --priority deploy --)
[[ "$run" =~ ^[1-9][0-9]*$ && "$attempt" =~ ^[1-9][0-9]*$ ]]

name="production-alias-invalid-$run-$attempt"
listing="$("${budget[@]}" api --paginate --slurp "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$name&per_page=100")"
runs="$(jq -er --arg name "$name" '
  if all(.[]; (.artifacts | type) == "array") then
    [.[] | .artifacts[] | select(.name == $name and .workflow_run.head_branch == "main") |
      .workflow_run.id | numbers | tostring] | unique | join("\n")
  else error("invalid artifact list") end' <<< "$listing")"
while read -r writer; do
  [[ -n "$writer" ]] || continue
  path="$("${budget[@]}" api "repos/$GITHUB_REPOSITORY/actions/runs/$writer" --jq '
    select(.head_branch == "main" and .head_repository.id == .repository.id and
      (.event == "workflow_run" or .event == "workflow_dispatch" or .event == "schedule")) | .path')"
  case "$path" in
    .github/workflows/production-controller.yml|.github/workflows/production-controller-health.yml|.github/workflows/production-marker-recovery.yml)
      echo "::error::Lease $run/$attempt was invalidated by run $writer."
      if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
        echo 'failure_subtype=production_alias_lease_revoked' >> "$GITHUB_OUTPUT"
      fi
      exit 1 ;;
  esac
done <<< "$runs"
