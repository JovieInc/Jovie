## Execute the task

- Before tools, classify as personal/jovie/mixed; [routing](../../.claude/rules/linear.md#task-routing-and-blocked-handoffs) and [recovery guard](../../scripts/backlog-orchestrator/PRIVATE_WORKFLOWS.md).
- Implement/fix requests authorize work through verification. State reversible
  assumptions.
- Keep existing edits and ownership. Use worktrees when needed.
- Query gbrain at start and before architecture/pricing calls (max 5); if down,
  put `gbrain-unavailable: <why>` in the PR.
- Set `JOVIE_AGENT_PROFILE` before editing. `coder` implements assigned work;
  non-coding profiles dispatch/verify; `no_agent` runs deterministic scripts only.
  See [ownership](../../.claude/rules/linear.md). No issue: declare `no Linear issue — ad-hoc`; else get the In Progress
  receipt.
- Inspect source; don't invent commands, config, routes, schemas, tokens, or
  services. Keep server/client/package boundaries. Before capability/UI expansion
  on every platform, apply [sourcing/IA](../../canon/ENGINEERING.md#capability-sourcing-and-ia-integration) ([native/web](../../canon/ENGINEERING.md#native--web--electron-boundary)).
- Routine GitHub/Linear writes (PR text, comments, labels, status, close,
  auto-merge) are pre-approved: [never ask](../../canon/FLEET.md#routine-writes).
  Ask Tim only for taste, outbound, new spend; ask first, why last; else do
  what a frontier lab would. Tools: survey; frontier over standard.
- Quantifiable decisions record **Ship now / Re-evaluate when / Then**; permanent
  taste/identity/security decisions use `EVENT:`. Track follow-ups in Linear.
  Remove legacy pause labels. Launch/core ships live, not behind flags (OS §1.16);
  only Tim-ordered kill switches exempt. External-authority paths ship
  disabled, tracked post-landing.

## Tools and workflow

Run `pnpm dev:check --keep` before a full web build, then `pnpm dev:check` after each edit. Stop the printed process group when done.
Use `pnpm dev:check --route /path` for errors in an open tab and Next DevTools `get_request_insights` for slow requests.

Use repo-root `pnpm` / `pnpm turbo`; `.nvmrc` and `package.json` pins are
authoritative. Secret-bound commands use Doppler. Never bypass hooks, weaken
gates, or use `--no-verify`. Installs: offline-first (environment.md).

Pick skills by intent; load entry + references. Edit `.tmpl` sources
and regenerate. CLAUDE.md stays a router; use Playwright only for repo web QA.
When a skill is missed, chosen for the wrong task, or gives bad instructions,
use [skill-papercut](../../.claude/skills/skill-papercut/SKILL.md). Record a
sanitized regression with `scripts/skill-evals/record.mjs` before working
around the failure.
Message agents: [Linear](../../canon/FLEET.md#fleet-bus).

Run `pnpm preflight:changed` before every push. Open PRs only with
`pnpm pr:open open|update N` (gate: pr-body-lint.mjs), never raw gh pr create.
A title starting with `fix:` fails Fleet Rules Evidence (and the first Source
Validation run) unless the body has a `## Red-before-green` heading and both
`- Failing command: <cmd>` and `- Failing run (before fix): <https://github.com/JovieInc/Jovie/actions/runs/ID>`.
Pass the body file to preflight (`--body-file`) before opening. Not a repair?
Use `chore`/`docs`/`refactor` and do not check the bug-fix box. A title scoped
`ci`, `perf`, `build`, `queue`, `throughput`, or `preflight` also fails the
first Source Validation run without a `## Win` section (claim, area, theme,
metric, verify). Copy the block from `scripts/lib/wins-ledger.mjs` `WIN_TEMPLATE`.
Before publication follow `docs/PR_FLOW.md`: coherent draft → rolling CI → review
and required checks. Auth/payment edits use CI + Migration Guard, not an extra
human merge gate. Sensitive surfaces: proxy, migrations, billing, entitlements,
onboarding, canonical tokens, and generated files.
