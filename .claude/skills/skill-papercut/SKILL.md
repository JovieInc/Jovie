---
name: skill-papercut
description: Record a skill papercut as a permanent eval case, then fix the skill. Use when an agent skill was not picked for a task it covers, was picked for a task it does not cover, or its instructions were wrong, stale or misleading, and before you work around the skill in silence.
---

# Skill papercut

A skill that misled you once will mislead the next agent too. A papercut is
cheap to record and becomes a test that holds every later PR to the fix.

## Record it

Pick the case that matches what happened, and write the prompt the way a user
would ask, with no secrets, customer data or private names.

- The skill should have been used and was not:
  `node scripts/skill-evals/record.mjs --skill <name> --should "<prompt>" --ref <issue or PR>`
- The skill was used for something it does not cover:
  `node scripts/skill-evals/record.mjs --skill <name> --should-not "<prompt>" --ref <issue or PR>`
- The skill was used, but its instructions gave a wrong result:
  `node scripts/skill-evals/record.mjs --skill <name> --task "<prompt>" --expect-excludes "<wrong thing>" --ref <issue or PR>`
  (also `--expect-includes`, `--expect-regex`, `--expect-skill`)

A red weekly eval receipt is itself the feed: when `live.mjs` reports a
decisive negative lift, run
`node scripts/skill-evals/record.mjs --from-receipt <receipts.json> --ref <the failing run>`
to source the task cases that caught the skill onto that run, then fix the
body. Transport `error` receipts re-run instead; no human needs to remember
the manual flags for an eval failure.

## Fix it in the same PR

1. Run `node scripts/skill-evals/route.mjs`. A routing case fails until the
   description names what the prompt asks for. Fix the description, not the
   prompt.
2. For a task case, fix the instructions in the skill body. Judge the fix with
   `node scripts/skill-evals/live.mjs --skill <name>`, which runs the agent with
   and without the skill in three paired attempts. It uses the sanctioned eval
   relay and reports the model and any proxy label.
3. Run `node scripts/skill-lint.mjs`. Keep the description short and keep the
   body under 500 lines.

A skill vendored from `scripts/skill-packs/packs.json` (gstack and the Vercel
packs) is fixed upstream. Record the case anyway, then note the pack and the
upstream issue in the PR instead of editing the vendored copy.
