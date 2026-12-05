#!/usr/bin/env bash
# api-budget: github-app-core 64/hr - scheduled label checks and draft publication for up to eight candidates
set -euo pipefail

result="$RUNNER_TEMP/patched-dependency-result.json"
title="deps: bump patched $PACKAGE to $TO"
body="$RUNNER_TEMP/patched-dependency-pr.md"
failure="$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).failure' "$result")"
labels=(--label dependencies --label automated)
{
  echo '## Summary'
  echo
  echo "Update $PACKAGE from $FROM to $TO and move its pnpm patch to the new version."
  echo
  echo "Qualification run: $RUN_URL"
  echo
  if [[ -n "$failure" || "$COMPATIBILITY" == true ]]; then
    labels+=(--label compat-check)
    echo '<!-- jovie-auto-ready: park -->'
    if [[ -n "$failure" ]]; then
      echo 'The existing patch needs to be rebased. Regenerate the lockfile and rerun the frozen install after resolving the failing hunk.'
      echo
      sed 's/^/    /' <<< "$failure"
    else
      echo 'Frozen install passed. Run the major-version compatibility checks before promoting this draft.'
    fi
  else
    echo 'The existing patch applies and the frozen install passed with lifecycle scripts disabled.'
    echo '<!-- jovie-auto-ready: on-green -->'
  fi
  echo
  echo '<!-- customer-changelog/v1 {"releaseWorthy":false} -->'
  echo
  echo '## Blast radius'
  echo
  echo '- What could break: consumers may rely on behavior that changed upstream or on a hunk that needs to be carried forward.'
  echo '- Proof: the linked qualification run records patch applicability and installation. Source checks and the merge queue qualify the resulting tree before landing.'
} > "$body"

if [[ -n "$failure" || "$COMPATIBILITY" == true ]]; then
  api=(node packages/api-client/cli.ts gh --priority repair)
  label_uri="repos/$GITHUB_REPOSITORY/labels/compat-check"
  if ! "${api[@]}" api "$label_uri" --silent; then
    "${api[@]}" label create compat-check --repo "$GITHUB_REPOSITORY" \
      --color D4C5F9 --description 'Patched dependency needs compatibility checks' \
      || "${api[@]}" api "$label_uri" --silent
  fi
fi

git config user.name 'jovie-bot[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
# Stage tracked files plus the single renamed patch. An orphaned branch may
# be reused only if it has the exact source tree qualified by this run.
git add -u
git add -- "patches/${PACKAGE/\//__}@$TO.patch"
git commit -m "$title"
remote="https://github.com/$GITHUB_REPOSITORY.git"
git_auth=(git -c credential.helper= -c 'credential.helper=!gh auth git-credential')
existing="$("${git_auth[@]}" ls-remote "$remote" "refs/heads/$BRANCH")"
if [[ -n "$existing" ]]; then
  "${git_auth[@]}" fetch --depth=1 "$remote" "refs/heads/$BRANCH"
  if ! git diff --quiet HEAD FETCH_HEAD; then
    echo "The previous attempt left a different source tree on $BRANCH." >&2
    exit 1
  fi
else
  "${git_auth[@]}" push "$remote" "HEAD:refs/heads/$BRANCH"
fi
node packages/api-client/cli.ts gh --priority repair -- pr create \
  --repo "$GITHUB_REPOSITORY" --base main --head "$BRANCH" --draft \
  --title "$title" --body-file "$body" "${labels[@]}"
