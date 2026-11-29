#!/usr/bin/env bash
# Assistant-bar A/B: generate replies on the base and head prompts, then grade
# both with the base branch's grader and cases (the head's only when the base
# has no grader yet, the bootstrap run). Prints AB_CASE / AB_SUMMARY /
# AB_RECEIPT lines; exits 0 for promote, 3 for hold, 4 for rollback.
#
# Usage: ab.sh <out-dir> [mode improve|guard] [samples]
set -euo pipefail

OUT_DIR=$1
MODE=${2:-improve}
SAMPLES=${3:-1}
ROOT=$(git rev-parse --show-toplevel)
BASE_SHA=$(git merge-base origin/main HEAD)
HEAD_SHA=$(git rev-parse HEAD)
WT="$OUT_DIR/base-tree"
SUITE=apps/web/tests/eval/assistant-bar
PRELOAD=./tests/eval/promptfoo/server-only-preload.mjs
mkdir -p "$OUT_DIR"

if [ "$BASE_SHA" = "$HEAD_SHA" ]; then
  # Nightly on main: compare against the previous main commit that touched chat.
  BASE_SHA=$(git rev-list -n 1 HEAD~1 -- apps/web/lib/chat "$SUITE" || git rev-parse HEAD~1)
fi
echo "assistant-bar: base $BASE_SHA head $HEAD_SHA mode $MODE samples $SAMPLES"

git worktree add --detach "$WT" "$BASE_SHA" >/dev/null
# Share the installed dependencies with the base tree.
while IFS= read -r dir; do
  rel=${dir#"$ROOT"/}
  [ -e "$WT/$rel" ] || ln -s "$dir" "$WT/$rel"
done < <(find "$ROOT" -maxdepth 3 -name node_modules -type d -prune -not -path "$WT/*")

GRADER_TREE="$WT"
if [ ! -f "$WT/$SUITE/grade.ts" ]; then
  echo "assistant-bar: base has no grader yet (bootstrap); using head's"
  GRADER_TREE="$ROOT"
  # The base arm still runs the base prompt; only the eval harness comes from
  # head. Copy the whole shared harness so both arms call the model the same
  # way (a missing workers-ai.ts once dropped the base arm's reasoning cap).
  mkdir -p "$WT/$SUITE"
  cp -R "$ROOT/$SUITE/." "$WT/$SUITE/"
  cp -R "$ROOT/apps/web/tests/eval/helpfulness/." "$WT/apps/web/tests/eval/helpfulness/"
fi

(cd "$WT/apps/web" && pnpm exec tsx --import "$PRELOAD" tests/eval/assistant-bar/generate.ts \
  --arm base --samples "$SAMPLES" --out "$OUT_DIR/base.json")
(cd "$ROOT/apps/web" && pnpm exec tsx --import "$PRELOAD" tests/eval/assistant-bar/generate.ts \
  --arm head --samples "$SAMPLES" --out "$OUT_DIR/head.json")

set +e
(cd "$GRADER_TREE/apps/web" && pnpm exec tsx --import "$PRELOAD" tests/eval/assistant-bar/grade.ts \
  --base "$OUT_DIR/base.json" --head "$OUT_DIR/head.json" --mode "$MODE" --out "$OUT_DIR/report.json")
status=$?
set -e
git worktree remove --force "$WT" >/dev/null 2>&1 || true
[ "$status" -eq 0 ] || exit "$status"

# RSI: failing head turns become proposed cases (artifact only; never fatal).
(cd "$ROOT/apps/web" && \
  pnpm exec tsx --import "$PRELOAD" tests/eval/assistant-bar/mine.ts \
  --report "$OUT_DIR/report.json" --out "$OUT_DIR/mined-proposed.json") \
  || echo "::warning::assistant-bar: failure mining did not finish"

decision=$(node -e "console.log(require('$OUT_DIR/report.json').receipt.decision)")
echo "assistant-bar decision: $decision"
case "$decision" in
  promote) exit 0 ;;
  hold) exit 3 ;;
  *) exit 4 ;;
esac
