#!/usr/bin/env bash
set -euo pipefail

output=.generated/REPOSITORY_SOURCES.md
python3 - "$output" <<'PY'
import json
import sys
from pathlib import Path

registry = json.loads(Path("repository-docs.json").read_text())
output = Path(sys.argv[1])
if registry["output"] != str(output) or output.resolve() != Path.cwd() / output:
    sys.exit("Source projections must stay in the generated directory")
if any(set(source) != {"path", "purpose"} for source in registry["sources"]):
    sys.exit("Declare source pointers, not file fingerprints")
PY
if ! git check-ignore -q "$output"; then
  echo "::error::The generated repository source map must be ignored and untracked"
  exit 1
fi
python3 scripts/repository_docs.py --write
python3 scripts/repository_docs.py
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  cat "$output" >> "$GITHUB_STEP_SUMMARY"
fi
