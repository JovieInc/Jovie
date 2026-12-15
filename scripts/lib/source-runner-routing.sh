#!/usr/bin/env bash
set -euo pipefail

scratch="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/jovie-source-routing.XXXXXX")"
trap 'rm -rf -- "$scratch"' EXIT
requirements=.github/requirements/pytest.txt
if [[ -n "${SOURCE_GUARD_TRUSTED_REF:-}" ]]; then
  [[ "$SOURCE_GUARD_TRUSTED_REF" =~ ^[0-9a-f]{40}$ ]]
  git show "$SOURCE_GUARD_TRUSTED_REF:$requirements" > "$scratch/requirements.txt"
  requirements="$scratch/requirements.txt"
fi

if ! python3 -m venv "$scratch/venv" 2>/dev/null; then
  if command -v virtualenv >/dev/null; then
    virtualenv "$scratch/venv"
  else
    python3 -m venv "$scratch/venv"
  fi
fi
python="$scratch/venv/bin/python"
"$python" -m pip install --quiet --disable-pip-version-check --require-hashes --only-binary=:all: -r "$requirements"
PYTHONDONTWRITEBYTECODE=1 PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 \
  env -u GH_TOKEN -u GITHUB_TOKEN \
  "$python" -B -m pytest -q -p no:cacheprovider \
  --basetemp="$scratch/pytest" scripts/tests/test_runner_routing.py
