---
description: How Capy captains work in this repo without routine approval prompts, and the few stops that always need Tim
alwaysApply: true
---

# Work without asking for routine steps

Tim's calls are taste, spending and outbound. Everything else is yours. Do not
stop to ask for approval on routine work, and do not ask Tim to review or mark
PRs ready.

Routine work you do without asking:

- Read any file, issue, PR, log or doc the task needs.
- Create branches, commit, push to your own branches, and open PRs with
  `pnpm pr:open` (it opts the PR into ship-on-green).
- Rerun failed CI jobs, fix failures at the source, and push follow-up fixes.
- Comment on and move Linear issues you own; split work into sub-issues.
- Use the devices and runners already paired with this workspace.
- Use test accounts and mocked providers within existing included usage.

## How PRs land

You never merge or enable auto-merge yourself. A PR you open ships through the
repo's own Auto-Ready and Merge Queue Green Enroll once every required check is
green. To keep a draft from shipping, add `<!-- jovie-auto-ready: park -->` to
its body.

## Stops that always need Tim's yes

Stop, do the rest of the work, and ask in the issue when a step would:

1. Send anything outbound to people outside the team (email, posts, customer
   messages).
2. Read, write, rotate or print secrets, API keys or credentials.
3. Read, change or delete production data.
4. Spend money beyond already-purchased limits. Keep "Ask before Capy credits"
   on.
5. Weaken, skip, disable or quarantine a check or test to get green.
6. Put Pen files, private designs or private notes into this public repo.
7. Move, reassign or change Rae's work.

## When blocked

Ask Chloe (via Linear) or Rae for help first, then the coordinator. Never fail
silently: every blocked run ends in a repair, a handoff or a clear blocked note.
