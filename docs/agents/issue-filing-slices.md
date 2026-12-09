# Issue filing: shippable slices and blockedBy

Symphony lanes and fleet filers share this contract ([JOV-17145](https://linear.app/jovie/issue/JOV-17145)).

## Positive rule

Write each design or marketing issue as **one shippable slice** keyed by **route + section**. When a step truly needs another issue's files or output:

1. Split that step into its own thin sub-issue.
2. Set a Linear **blockedBy** relation from the dependent slice to the prerequisite issue.
3. Name the shared file or surface in the description (overlap context only — not a wait).

Do **not** encode sequencing only in prose (`starts after`, `wait until`, `starts when`, `once … merges`). Prose without a relation is a triage defect.

## Writers

- Dream pass (`scripts/truth/dream.mjs`): one route-sized finding per Codex issue unless Tim-list.
- Decomposition pass (`scripts/lanes/decompose_pass.py`): `blockedBy` array per child; outbox create applies relations.
- Shared JS intake (`scripts/lib/linear-issue-intake.mjs`): optional `blockedByIdentifiers` on upsert.
- Design taste jury filings: keep acceptance scoped to one surface.

## Lanes admission

Backlog refill and admission **wait only on mirrored blockedBy** relations, not description regexes. When a blocker is Done (or leaves the open mirror), the dependent issue is no longer held for that edge.

## Triage and doctor

- Triage: a wait in prose without `blockedBy` is a defect — split the work or add the relation.
- Doctor: `scripts/lanes/blocked_by_hygiene.py` scans Todo/Backlog, posts one aggregated comment per run on the hygiene issue, and clears stale `blockedBy` edges automatically.

## Chloe / Lola / marketing agents

Load this doc with `docs/marketing/AGENT_GUIDE.md` before filing multi-route marketing or design issues. Default to one route per issue; link dependents with `blockedBy`, not sequencing paragraphs.