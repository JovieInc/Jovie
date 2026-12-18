#!/usr/bin/env bash
set -euo pipefail

if [[ "${APP_STORE_SUBMIT_HOLD:-}" != released ]]; then
  echo 'Jovie iOS App Store submissions are held. Tim must authorize release of APP_STORE_SUBMIT_HOLD.' >&2
  exit 1
fi
