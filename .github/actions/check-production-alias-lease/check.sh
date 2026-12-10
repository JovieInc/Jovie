#!/usr/bin/env bash
# api-budget: github-app-core 48/hr - download exact-attempt receipts and verify cross-run provenance at release boundaries
set -euo pipefail

run="${PRODUCTION_ALIAS_LEASE_SOURCE_RUN_ID:-$GITHUB_RUN_ID}"
attempt="${PRODUCTION_ALIAS_LEASE_SOURCE_RUN_ATTEMPT:-$GITHUB_RUN_ATTEMPT}"
root="${PRODUCTION_ALIAS_LEASE_POLICY_ROOT:-$GITHUB_ACTION_PATH/../../..}"
budget=(node "$root/packages/api-client/cli.ts" gh --credential controller-alias-read --priority deploy --)
[[ "$run" =~ ^[1-9][0-9]*$ && "$attempt" =~ ^[1-9][0-9]*$ ]]
printf 'source_run=%s\nsource_attempt=%s\n' "$run" "$attempt" >> "$GITHUB_OUTPUT"
if [[ -z "${PRODUCTION_ALIAS_LEASE_PATH:-}" ]]; then
  if [[ "$run" != "$GITHUB_RUN_ID" ]]; then
    producer="$("${budget[@]}" api "repos/$GITHUB_REPOSITORY/actions/runs/$run/attempts/$attempt")"
    jq -e '.path == ".github/workflows/production-controller.yml" and .head_branch == "main" and
      .head_repository.id == .repository.id and (.event == "workflow_run" or .event == "workflow_dispatch")' \
      <<< "$producer" >/dev/null
  fi
  dir="$(mktemp -d "$RUNNER_TEMP/lease.XXXXXXXX")"
  "${budget[@]}" run download "$run" --repo "$GITHUB_REPOSITORY" \
    --name "production-alias-lease-$run-$attempt" --dir "$dir"
  export PRODUCTION_ALIAS_LEASE_PATH="$dir/production-alias-lease.json"
  printf 'PRODUCTION_ALIAS_LEASE_PATH=%s\n' "$PRODUCTION_ALIAS_LEASE_PATH" >> "$GITHUB_ENV"
fi
if [[ -z "${EXPECTED_PRODUCTION_DEPLOYMENT_ID:-}" ]]; then
  EXPECTED_PRODUCTION_DEPLOYMENT_ID="$(jq -er '.promotedDeploymentId | select(test("^dpl_[A-Za-z0-9]+$"))' "$PRODUCTION_ALIAS_LEASE_PATH")"
  export EXPECTED_PRODUCTION_DEPLOYMENT_ID
fi
node "$root/.github/scripts/production-alias-lease.mjs" check
exec bash "$root/.github/actions/check-production-alias-lease/check-invalidation.sh" "$run" "$attempt"
