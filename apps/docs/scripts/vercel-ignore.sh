#!/usr/bin/env bash

# Vercel expects 0 to skip a build and 1 to build. An unavailable base or
# Git checkout must build so a missing comparison never suppresses docs.
root="$(git rev-parse --show-toplevel)" || exit 1
base="${VERCEL_GIT_PREVIOUS_SHA:-HEAD^}"

git -C "$root" diff "$base" HEAD --quiet -- \
  apps/docs \
  packages \
  pnpm-lock.yaml \
  docs/FEATURE_REGISTRY.md \
  apps/web/constants/routes.ts || exit 1
