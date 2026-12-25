#!/usr/bin/env bash
set -euo pipefail

# Setup already fetched the direct URL when it created the schema-only branch.
# Suites look up that same branch independently on their own runners.
if [[ -n "${SETUP_CONNECTION_FILE:-}" ]]; then
  branch=$(jq -er '.branch_name' "$SETUP_CONNECTION_FILE")
  [[ "$branch" == "visual-regression-${GITHUB_RUN_ID:?}" ]]
  url=$(jq -er '.db_url' "$SETUP_CONNECTION_FILE")
  printf 'branch_name=%s\n' "$branch" >> "$GITHUB_OUTPUT"
else
  : "${NEON_API_KEY:?}" "${NEON_PROJECT_ID:?}"
  [[ "${VISUAL_BRANCH:?}" == "visual-regression-${GITHUB_RUN_ID:?}" ]]
  if ! url=$(npx --yes neonctl connection-string "$VISUAL_BRANCH" \
    --project-id "$NEON_PROJECT_ID" --role-name neondb_owner \
    --database-name neondb --no-analytics --no-color 2>/dev/null); then
    echo '::error::Could not resolve the visual Neon branch.'
    exit 1
  fi
fi

if [[ ! "$url" =~ ^postgres(ql)?://[^[:space:]]+$ ]]; then
  echo '::error::Invalid visual Neon connection.'
  exit 1
fi
# Escape percent signs for the runner command, including URL-encoded passwords.
printf '::add-mask::%s\n' "${url//%/%25}"
printf 'DATABASE_URL=%s\n' "$url" >> "$GITHUB_ENV"
