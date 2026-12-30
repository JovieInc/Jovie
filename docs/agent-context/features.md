# Feature map

Machine-readable index of product features to routes, files, tests, and owners.
Agents maintain [`feature-map.json`](feature-map.json). Do not grow `AGENTS.md`
or `CLAUDE.md` with this detail.

## Check

`node scripts/feature-map/check.mjs` fails a PR when:

1. A changed path belongs to a feature and that feature's map entry is unchanged.
2. Unmapped product files under `apps/web/{app,components,lib,tests}` grow past
   the shrink-only baseline in `scripts/feature-map/gaps-baseline.json`.
3. The map schema is invalid or a listed file/test is missing.

A shrink (mapping a previously unmapped file) passes. Tighten later with
`node scripts/feature-map/check.mjs --tighten`.

## Update an entry

When a PR touches a feature, bump that feature's `revision` and refresh
`routes`, `prefixes`, `files`, `tests`, `owner`, or `invariants` if they moved.

## Context packs

On Linear task start run `pnpm context-pack -- --issue JOV-XXXX`. The pack
carries matching map entries, files, invariants, recent related PRs, and GBrain
cards so the agent does not reread the repo.
