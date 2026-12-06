#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
pnpm install --frozen-lockfile
bash scripts/hooks/verify-git-hooks.sh
