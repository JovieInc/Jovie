---
description: Capy agents ship routine work without asking; only the stops below need Tim
alwaysApply: true
---

# Capy autonomy

Applies to every Capy agent and captain working in this repo. [AGENTS.md](../../AGENTS.md)
and [canon/FLEET.md](../../canon/FLEET.md#routine-writes) stay the authority. This
file lists which steps are routine, so Capy does them instead of asking.

## Do these without asking

Never stop to ask Tim, or end a turn on "should I…?", for any of these:

- Create branches, commit, and push to your own branch.
- Open draft PRs, edit titles and bodies, add labels and comments, and resolve
  review threads. Write PR text through `pnpm pr:open` and `pnpm pr:comment`.
- Rerun failed CI, fix the cause, and push again.
- Mark a PR ready once its exact head is green and request squash auto-merge
  (`pnpm pr:open` does both). Never ask Tim to review or approve a PR.
- Write Linear issues, sub-issues, comments, status, labels, and assignment.
- Use the paired Macs (Capy Settings → Devices) for builds, tests, and
  simulators. Keep keep-awake on and work local to the Mac.
- Install the repo's locked packages and Playwright's pinned Chromium in the
  workspace.
- Make correctness calls yourself: pick what a frontier lab would do, and note
  the choice in the PR. When a detail is unspecified, take the reasonable
  default and keep going.
- Unblock anything an agent can fix. Report only what truly needs Tim.

## Stops

Ask Tim first, or don't do it:

- **Outbound:** anything sent to customers or anyone outside the company,
  including from Tim's mailbox.
- **Secrets:** never read, print, create, rotate, or commit credentials or keys.
- **Production data:** no edits or deletes. Use test accounts.
- **Money:** no spend beyond already-purchased limits. Keep "Ask before Capy
  credits" on, and never move work to paid cloud machines when included usage
  runs out.
- **Checks:** never skip, disable, quarantine, or loosen a test, gate, required
  check, or branch protection to get green. Fix the cause.
- **Private designs:** Pen files, private design exports, private notes, and
  chat transcripts never enter this public repo.
- **Rae's Pen frames:** don't edit, move, or overwrite them.
- **Taste:** design direction goes to Tim as a review, never a guess.

Required checks gate every merge. Nothing in this file bypasses them.
