---
name: pr-ship
description: Open a GitHub pull request and leave landing to the GitHub merge queue. Use when shipping a branch, when `/pr` is unavailable, or when a harness needs a portable land path that does not push to main.
---

# pr-ship

Landing is the GitHub merge queue. GitHub required checks gate the PR.
Agents do not merge, do not push to `main`, and do not edit their own checks.

## Steps

1. Commit on a feature branch.
2. Run `pnpm preflight:changed`.
3. Push the branch.
4. Open the PR against `main` with `pnpm pr:open open`.
5. Stop. GitHub required checks and the merge queue land a green PR.

## Do not

- `git push` to `main`
- Merge the PR yourself
- Add a custom enroll, intake, or land script
- Weaken or skip a required check
