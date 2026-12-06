#!/usr/bin/env bash
# A merge group's ci-fast lanes diff against merge-base(HEAD, origin/main).
# Each job fetched main at its own time, so shards of one run straddled a
# main advance and chose different lanes: run 47592499092 ran structural
# lanes shards b/d and skipped a/c ("Inconsistent lanes coverage
# receipts"). Pin every job to the one snapshot ci-path-changes took
# (outputs.lane_main_sha). A missing or foreign snapshot fails closed.
set -euo pipefail
[[ "${EVENT_NAME:-}" == 'merge_group' ]] || exit 0
if [[ ! "${LANE_MAIN_SHA:-}" =~ ^[0-9a-f]{40}$ ]]; then
  echo "::error title=Merge-group lane base::ci-path-changes gave no live-main snapshot (lane_main_sha)"
  exit 1
fi
if ! git merge-base --is-ancestor "$LANE_MAIN_SHA" HEAD; then
  echo "::error title=Merge-group lane base::live-main snapshot $LANE_MAIN_SHA is not an ancestor of HEAD"
  exit 1
fi
git update-ref "refs/remotes/origin/${BASE_BRANCH:-main}" "$LANE_MAIN_SHA"
echo "Pinned origin/${BASE_BRANCH:-main} to this run's live-main snapshot $(git rev-parse --short "$LANE_MAIN_SHA")."
