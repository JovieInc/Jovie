{SUMMARY}
## Summary

Before: the run detected content changes in these admitted upstream skill or reference packs.

After: each pack carries its configured upstream revision (default branch or stable release tag), with Jovie's own edits kept by a three-way merge:

{PACKS}

How: `node scripts/skill-packs/freshness.mjs --apply`, run once a week by the Node Runtime Freshness workflow ({RUN_URL}). Only packs that merged with no conflict and no risky upstream addition move; the run's receipt artifact `skill-pack-freshness` lists every changed file, held pack and catalog discovery. New skill names are classified through the existing repair workflow before activation; Markdown reference imports do not install plugin hooks or change application dependencies.

Refs JOV-17022.

Leave this PR for independent review. Attach the approval or a receipt for its exact head SHA before requesting merge.

## Verification

- The skill governance guard passed on the merged tree before this PR opened.
- Review any advisory prompt-injection findings in the freshness artifact.
- Full PR CI and the merge queue on the combined head, including the skill governance, agent-context and instruction evals.

<!-- customer-changelog/v1 {"releaseWorthy":false} -->

## Guardrail

- Class: third-party skill drift
- Existing: scripts/skill-packs/freshness.mjs (risk scan and merge), scripts/skill-governance-guard.mjs
- Enforced at: node-runtime-freshness.yml skill-packs job, then PR CI
- Heals: the next weekly run moves the pack again; a pack that cannot move fails the job and opens a repair issue
- Status: NOW
- Simulation: n/a
- Encoded in: scripts/skill-packs/freshness.test.mjs, scripts/skill-packs/summary.contract.test.mjs

## Blast radius

- What could break: an agent skill's instructions change under every agent that loads it.
- Proof: this PR's required checks; rollback is a revert, and `scripts/skill-packs/packs.json` keeps each pack's `previousRef`.

## Win

- Claim: {COUNT} vendored skill pack(s) moved to the current upstream revision without a hand-edited pin PR
- Area: ci
- Theme: agent-skills
- Metric: movable_skill_packs_behind_upstream | packs | lower | {COUNT} | 0 | skill-pack-freshness receipt vs scripts/skill-packs/packs.json | node scripts/skill-packs/freshness.mjs
- Verify: {RUN_URL}
- Probe: on main after merge, run node scripts/skill-packs/freshness.mjs and count the packs listed above that it does not report as fresh
