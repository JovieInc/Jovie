#!/usr/bin/env bash
# Read-only regression check for the JOV-16623 PR supersession.
# api-budget: github-user-core 4/hr - four REST reads per manual verification, estimated at one run per hour
set -euo pipefail

repo=JovieInc/Jovie
branch=claude/project-thread-zm5ane
comment="Superseded by #28182, Summer's WorkOrder for JOV-16623. The branch is kept; reopen this PR if that was wrong."

github() {
  node packages/api-client/cli.ts gh --priority default -- "$@"
}

check() {
  if [[ "$1" != "$2" ]]; then
    printf 'FAIL: %s\n' "$3" >&2
    exit 1
  fi
}

superseded=$(github api "repos/$repo/pulls/27740" --jq '[.state, .merged, .head.ref] | @tsv')
check "$superseded" "$(printf 'closed\tfalse\t%s' "$branch")" '#27740 must be closed unmerged'
replacement_merged=$(github api "repos/$repo/pulls/28182" --jq '.merged')
check "$replacement_merged" true '#28182 must be merged'
retained_ref=$(github api "repos/$repo/git/ref/heads/$branch" --jq '.ref')
check "$retained_ref" "refs/heads/$branch" 'the superseded branch must still exist'

posted_comment=$(github api "repos/$repo/issues/comments/7509429882" --jq '.body')
check "$posted_comment" "$comment" 'the supersession comment must match the requested text'

printf 'PASS: #27740 is closed unmerged, #28182 is merged, and the branch and comment are present.\n'
