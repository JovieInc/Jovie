# Copywriting rule promotion

Use the same corpus for the current and proposed rules. Include the new
regression case in both runs so the current rules can demonstrate the miss.
Run these commands from the respective checkouts, using an absolute corpus path
and keeping the snapshots outside the checkouts.

```sh
# Current rules
pnpm exec tsx packages/copy/copywriting-promotion.ts snapshot /path/to/copywriting.json > /tmp/copy-base.json
# Proposed rules
pnpm exec tsx packages/copy/copywriting-promotion.ts snapshot /path/to/copywriting.json > /tmp/copy-candidate.json
pnpm exec tsx packages/copy/copywriting-promotion.ts compare /tmp/copy-base.json /tmp/copy-candidate.json
```

The comparison exits successfully when a rule catches an expected miss or clears
a finding on a preferred line, with no case losing an expected detection or
gaining a finding on its preferred line. A tie or regression is a reason to
revise or revert the proposed rule. Update the committed scorecard after a
passing comparison and include the comparison result in the PR.

Word counts remain on the fixture scorecard. The same lines are scored on both
revisions, so word counts cannot show a rule improvement. Skill instruction
changes need separate evidence from generated copy, including preservation of
the brief and its claims. Tim owns the taste decision.
