---
name: command-pack
description: Load Jovie procedures as portable SKILL.md instead of Claude slash-commands. Use when a harness cannot run `.claude/commands/*.md`, when swapping builder harnesses, or when asked for `/orchestrate`, `/pr`, `/next-linear`, or another Claude command.
---

# command-pack

Claude slash-commands under `.claude/commands/` stay in place for Claude hosts.
Any other harness loads the same work from portable `SKILL.md`.

## Portable replacements

| Host command | Portable skill |
| --- | --- |
| `.claude/commands/next-linear.md` | `next-linear` |
| `.claude/commands/pr.md` | `pr-ship` |
| `.claude/commands/orchestrate.md` | Do not walk open PRs. Take work from Linear (`next-linear`). Land through the GitHub merge queue (`pr-ship`). |

## Remaining host commands

These files stay for Claude. A harness that cannot load slash-commands reads
the matching markdown as procedure text, then ships with `pr-ship`:

`a11y-audit`, `audit-db-connections`, `audit-routes`, `autopilot`,
`check-migrations`, `clean`, `design-audit-swarm`, `drain`,
`generate-migration`, `ideate`, `ideate-code`, `ideate-perf`,
`ideate-quality`, `ideate-ui`, `market-research`, `migrate-main`,
`migrate-production`, `neon-backup`, `perf-check`, `perf-loop`,
`qa-swarm-design-jury`, `qa-swarm-diff-review`, `qa-swarm-explore`,
`qa-swarm-flaky-hunter`, `qa-swarm-test-gen`, `qa-swarm-vision`,
`session-start-hook`, `simplify`, `smoke-sentry`, `sonar-fix`, `swarm`,
`sync-permissions`, `turbo-docs`, `verify`.

## Contract

- Skills: `SKILL.md` under `.claude/skills/` and `.agents/skills/`.
- Memory: GBrain MCP only.
- Work: Linear only.
- Landing: GitHub merge queue and GitHub required checks.
- Do not remove running schedulers.
- Do not add owned orchestration.
