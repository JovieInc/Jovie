#!/usr/bin/env bash
# Decides whether the PR-stage check-vercel-function-size job pulls preview env,
# builds and measures (writes applicable=true|false to $GITHUB_OUTPUT).
#
# Trust decides, not token presence (JOV-17682 follow-up). Dependabot and fork
# PRs are untrusted: they never pull preview env here, even when the run holds a
# token. Dependabot runs read Dependabot-scoped secrets, and a project-scoped
# VERCEL_TOKEN there fails `vercel pull` with "User not found (404)" (runs
# 50375009055, 52109445801), which blocked dependency and security PRs once the
# check became required. The merge-group job measures every change in full, on
# the queue's trusted context, before it lands, and it has no skip path.
#
# Env: BASE_REF, HAS_VERCEL_TOKEN ('true'|'false'), PR_AUTHOR, RUN_ACTOR,
# HEAD_REPO, BASE_REPO, GITHUB_OUTPUT.
set -euo pipefail

: "${BASE_REF:?BASE_REF is required}"
: "${GITHUB_OUTPUT:?GITHUB_OUTPUT is required}"

DEPENDABOT='dependabot[bot]'
untrusted=''
if [ "${HAS_VERCEL_TOKEN:-false}" != 'true' ]; then
  untrusted='no Vercel credential in this run'
elif [ "${PR_AUTHOR:-}" = "$DEPENDABOT" ] || [ "${RUN_ACTOR:-}" = "$DEPENDABOT" ]; then
  untrusted='Dependabot PR'
elif [ -z "${HEAD_REPO:-}" ] || [ "${HEAD_REPO}" != "${BASE_REPO:-}" ]; then
  untrusted='fork PR'
fi

if [ -n "$untrusted" ]; then
  echo "applicable=false" >> "$GITHUB_OUTPUT"
  echo "::notice::Untrusted PR run (${untrusted}): no preview env is pulled here. The merge-group check-vercel-function-size job measures this change in full, with Vercel access, before it lands."
  exit 0
fi

base_sha="$(git merge-base "origin/${BASE_REF}" HEAD)"
if git diff --quiet "$base_sha"...HEAD -- \
  apps/web \
  packages \
  pnpm-lock.yaml \
  vercel.json \
  .github/scripts/check-vercel-function-size.mjs \
  .github/scripts/ci/vercel-size-pr-applicability.sh \
  .github/workflows/check-vercel-function-size.yml; then
  echo "applicable=false" >> "$GITHUB_OUTPUT"
  echo "No Vercel/serverless surfaces changed; non-applicable receipt recorded."
else
  echo "applicable=true" >> "$GITHUB_OUTPUT"
fi
