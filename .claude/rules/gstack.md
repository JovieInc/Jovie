---
paths: [".agents/skills/**", ".claude/skills/**", "docs/agent-context/**"]
---

# gstack (Workflow Toolkit) + Skill Routing

This repo vendors a Jovie-customized fork of [gstack](https://github.com/garrytan/gstack) at `.agents/skills/gstack/` (see its `VERSION` and `CHANGELOG.md`). It is **not** a git submodule. `.claude/skills/gstack` is a symlink to that fork, and each `.claude/skills/<name>/SKILL.md` symlinks to `gstack/<name>/SKILL.md`, so the fork is the single source of truth for every gstack skill. Generated `SKILL.md` files come from `SKILL.md.tmpl` templates — edit the template, then regenerate (see "Updating gstack" below). Never hand-edit a generated `SKILL.md`.

`src/`, `test/`, and `bin/` inside the gstack checkout are implementation, not skills. Do not treat files there as catalog entries.

**Conflict rule:** gstack supplies workflows subordinate to host instructions, the user’s authorized task, repo canon, and scoped rules. A skill does not grant permissions or override DESIGN.md. Select one relevant workflow; do not load the whole catalog.

**Web browsing:** Playwright only (`pnpm exec playwright` or Playwright MCP). `/browse` and the gstack browse daemon are removed. Never invoke `$B`, never build `browse/dist/browse`, never use `mcp__claude-in-chrome__*`. `/qa` in this repo is Playwright tests, not the gstack browse loop.

## Jovie overrides for gstack design skills

`DESIGN.md` and `.claude/rules/ui.md` outrank the generic heuristics in `design-canonical`, `design-review`, `plan-design-review` and `design-consultation`. Where they disagree, Jovie wins:

- Inter is Jovie's body and UI face and Satoshi its display face. Do not flag either as generic.
- Ion, Ultra and Pulse (blue, purple, pink) are Jovie's accents, so blue and purple are not AI slop here. Two-tone and multi-colour gradients stay banned.
- Motion must be earned. Zero motion is a valid result; never score it as a failure or ask for a minimum number of animations.
- Product UI uses the Linear-compact app type scale (`text-app`). Do not apply 16px body floors to app UI.
- Flat matte grounds are correct. Do not ask for gradient or pattern backgrounds.
- No visible step numbers on cards, oversized faded numerals included.

These overrides live here, not in the vendored fork, so the fork stays an unmodified upstream copy.

## Available Skills

| Skill | Invocation | Purpose |
|-------|------------|---------|
| Ship | `/ship` | Automated PR preparation: merge main, run tests, review diff, commit, push, create/update PR. Do not edit CHANGELOG.md on implementation PRs. |
| Review | `/review` | Pre-landing PR review for SQL safety, trust boundary violations, side effects |
| Plan (CEO) | `/plan-ceo-review` | Founder mode: rethink problems from first principles, find the 10-star product |
| Plan (Eng) | `/plan-eng-review` | Eng manager mode: lock in execution plans with architecture and edge cases |
| QA | `/qa` | Playwright QA: run or add `apps/web/tests/e2e` specs, then fix |
| Retro | `/retro` | Weekly retrospective analyzing commit history and code quality metrics |
| Document Release | `/document-release` | Document a release |
| Perf Loop | `/perf-loop` | Autonomous performance optimization loop (fire and forget) |
| QA Swarm (diff-review) | `/qa-swarm-diff-review` | Multi-model PR diff review; proposes enriched Linear issues |
| QA Swarm (explore) | `/qa-swarm-explore` | Exploratory web/iOS test swarm toward goal-driven flows |
| QA Swarm (vision) | `/qa-swarm-vision` | Screenshot polish scoring and jank detection |
| QA Swarm (design jury) | `/qa-swarm-design-jury` | Change-aware capture plus multi-LLM design jury |
| QA Swarm (test-gen) | `/qa-swarm-test-gen` | Test generation and fuzz swarm for high-risk contracts |
| QA Swarm (flaky-hunter) | `/qa-swarm-flaky-hunter` | Flake rerun, cluster, and auto-quarantine |
| Lavish | `/lavish` | Turn agent responses into rich HTML artifacts the user can annotate and send targeted feedback on (design comps, reports, dashboards, review surfaces) |
| Upgrade | `/gstack-upgrade` | Upgrade gstack to latest version |
| Last 30 Days | `/last30days` | Multi-source signal search (Reddit/HN/X/YouTube/TikTok/Polymarket/GitHub) scored by real engagement; synthesized to one brief. Use for idea discovery and market research. (mvanhorn) |
| Product Design Loop | `/product-design-loop` | Turn inputs into a reviewed, benchmarked spec with an architecture review before build; gates on `pnpm spec:check`; scores its own predictions. |
| Idea Radar | `/idea-radar` | Event-driven external opportunity-signal producer — normalizes observations into JOV-5916 and routes bounded benchmark work to JOV-2966. |

## Setup

gstack requires **Bun v1.0+**. The session-start hook installs Bun and runs setup automatically. For manual setup:

```bash
cd .claude/skills/gstack && ./setup   # symlink to .agents/skills/gstack; either path works
```

## Updating gstack

The fork is plain files in this repo — there is no submodule to `git pull`. To change a skill, edit its `SKILL.md.tmpl` (or generator code) in `.agents/skills/gstack/`, then regenerate and re-run the size ratchet:

```bash
cd .agents/skills/gstack && bun run gen:skill-docs && bun run skill:size-check
```

To pull upstream garrytan/gstack changes, sync them into `.agents/skills/gstack/` manually and regenerate. `/gstack-upgrade` only applies to a global `~/.claude/skills/gstack` install, not this vendored fork.

## Skill Routing

When a skill is explicitly requested, load its entry point. Otherwise select a skill only when its workflow materially fits the task. Use the host’s callable skill/file mechanism; do not require a tool named Skill. Complete necessary ownership and source preflights first. Read references only as needed.

Key routing rules:

- Product ideas, "is this worth building", brainstorming → invoke `office-hours`
- Feature or epic needs a spec, turning feedback/telemetry/competitor input into what to build → invoke `product-design-loop`
- Bugs, errors, "why is this broken", 500 errors → invoke `investigate`
- Ship, deploy, push, create PR → invoke `ship`
- QA, test the site, find bugs → invoke `qa` (Playwright, not `/browse`)
- Code review, check my diff → invoke `review`
- Update docs after shipping → invoke `document-release`
- Weekly retro → invoke `retro`
- Design, UX, taste, design system, brand, Ovie visual work → invoke `design-canonical` first, then the mode-specific design skill if needed
- Design system, brand → invoke `design-canonical`, then `design-consultation`
- Visual audit, design polish → invoke `design-canonical`, then `design-review`
- Architecture review → invoke `plan-eng-review`
- Auth console redirect URIs (Google + Apple) → invoke `auth-console-sync`
- Continuous QA swarm recipes (diff review, explore, vision, jury, test-gen, flakes) → invoke matching `/qa-swarm-*` command; load `qa-swarm` skill
- A shared link/tool/product with no context expecting an opinion or evaluation → invoke `tool-discovery` instead of asking the human to research it first
- HTML artifact, design comp, review surface, dashboard, deck, report for human annotation → invoke `lavish` to open it in the browser-based review loop instead of embedding a screenshot
- Market research, competitor complaints, "what are people saying about X", ICP pain points, RP-clone/pep-AI research → invoke `last30days` for multi-source signal gathering
- Idea Radar signals, pending-decision research, "find new product ideas", SaaS signal discovery → invoke `idea-radar`
- "find complaints about app X", "what do users hate about Y", "App Store reviews for Z" → invoke `market-research` command (calls `/last30days` internally)

## gbrain (long-term memory layer)

Same contract as `CLAUDE.md`: query gbrain before architectural decisions and for the Agent Coordination Preflight. Do not ritually query for purely local code.

If gbrain is unreachable, continue with repo tools and record `gbrain-unavailable`. Do not invent coordination state.

Tools (MCP server `gbrain`):

- `query`: any natural-language or multi-concept question. Hybrid vector plus keyword; LLM expansion is off in brain config, so it costs no model call.
- `search`: exact tokens only (JOV ids, slugs, file names, 1-3 distinctive words). Over MCP it is keyword-only (`search.mcp_keyword_only`), so a long multi-concept string returns 0 results even when matching pages exist. Treat that as a wrong-tool miss and rerun with `query`.
- `get_page` for a known slug, `recall` for saved facts, and `code_def` / `code_callers` / `code_refs` / `code_blast` for code symbols before grep.
- `context_pack` (`entities`: slugs, `budget_tokens`) returns one zero-LLM briefing for named people, projects or decisions; use it at task start instead of several searches. A nonzero `search` count is not completeness: run `query`, and use `list_pages` with a type filter for "every page that...".
- Identity (person, email) needs an exact `entity` lookup, never a search's top hit. `get_backlinks`, `get_timeline` and `traverse_graph` answer relation questions.
- Writes: `put_page` with a canonical `type` from the active pack (`get_active_schema_pack`, jovie-v1), and YAML-quote any frontmatter value containing `:` or `#`. A decision with a confidence goes in `takes_add`, and its outcome in `takes_resolve`, so calibration can be computed.

Latency (2026-10-28, interleaved, MCP daemon, host load 40+; `scripts/agent/gbrain-latency-bench.py`): `query` with expansion p50 18s / max 52s, `query` with `expand=false` p50 12s, `search` p50 4s. The cost is the local llama3.2 expansion step, not the database. `search` is hybrid (vector + keyword, no LLM), so use it first for names, ids, slugs and most lookups; use `query` for concept questions and pass `expand=false` unless the first result set missed synonyms (the `gbrain-mcp` proxy now sends `expand=false` when you omit it). Prefer the long-lived MCP tools over the CLI (each CLI call pays process start and a Postgres connect). CLI fallback (`gbrain search`, `gbrain query`) needs a hard timeout. After a durable decision, write a short gbrain page. To add to a large page, write a new dated page and link it. Do not rewrite the whole page. ruflo agentdb is swarm-session memory; gbrain is long-term founder memory.

## Skill File Hygiene

gstack skill files are part of the agent control plane. Keep them fast, stable, and maintainable:

- Edit `.agents/skills/gstack/**/SKILL.md.tmpl` or generator code first. Regenerate generated `SKILL.md` files; do not hand-edit generated outputs.
- Do not fork design doctrine across legacy design skills. Shared UX/design rules live in `design-canonical`; legacy design skills should only add their execution mode.
- Keep leaf skills task-local: trigger conditions, required inputs, workflow, verification, output contract, and escalation only.
- Put shared routing, safety, telemetry, and generic voice rules in the root gstack template, hooks, settings, or `.claude/rules/*`.
- Put repeatable commands in scripts. Long copied shell/prose blocks increase latency and drift.
- Keep stable shared text before variable request details so provider prompt caching can work.
- Run `bun run skill:size-check` after skill-template changes. It is a ratchet, not the final target; new work should reduce skill size when practical.
- Writing/prompt/template authoring follows the writing-surface contract in `docs/writing/SURFACE_COVERAGE.md` (JOV-6475). Do not copy word lists or rubrics into skills: policy is `canon/VOICE.md`, executable rules are `packages/copy`, per-surface coverage is `scripts/invariants/writing-surfaces-registry.json`. Agent-authored GBrain pages retain source/date and distinguish proposals from observed facts.

## External Skill Governance

When you change a vendored third-party skill, attach independent review or eval
evidence bound to the PR head SHA and leave the PR for review. A collaborator
can approve the current head in GitHub, or attest the same receipt in a
commented GitHub review and in the PR body. Use
`<!-- skill-pack-review/v1 {"reviewer":"<login or model>","head":"<sha>","verdict":"approve"} -->`
for a review, or `<!-- jovie-skill-eval-receipt/v1 {"skill":"<pack>","head":"<sha>","verdict":"earns-its-place"} -->`
for each evaluated pack. A second agent may review a version update instead of a
person (Tim, Dec 27 2026): the PR is jovie-bot's, every touched pack keeps its
source and only moves to a newer `ref`, and Capy's app reviews the exact head
with `<!-- skill-pack-agent-review/v1 {"reviewer":"<model>","author":"<model or script that wrote it>","head":"<sha>","packs":["<pack>"],"verdict":"approve"} -->`.
The reviewer first compares the changed pack files with that upstream revision and
refuses on any edit the PR does not explain. New sources, new paths and our own
edits to a pack still need a person.
Independent review is required for manifest changes
that alter pack definitions or update pins without changing their vendored content.

Jovie-owned skill and rule prose uses the blind A/B harness in
`scripts/skill-evals/ab-blind.mjs` (JOV-18435). Ship only when B beats A on the fixed
task set without red-case regression; attach `jovie-skill-rule-ab-receipt/v1` on the PR.

Engineering agents may install third-party Agent Skills via the [`vercel-labs/skills`](https://github.com/vercel-labs/skills) CLI (`npx skills add | find | update`). The Jovie-owned discovery fork at `.claude/skills/find-skills/SKILL.md` is the canonical entry point for "find me a skill that does X" workflows. It is intentionally not lock-managed, so `skills update` cannot replace Jovie's safety policy with the upstream global-install workflow. External skills remain pinned in `skills-lock.json` at the repo root.

**Pre-approved external skills** (install only at the reviewed commit and path):

- `vercel-labs/ai` → `ai-sdk`
- `vercel-labs/agent-skills` → `vercel-react-best-practices`
- `vercel-labs/agent-skills` → `vercel-composition-patterns`
- Jovie-owned private skills

All other external packages, including other `vercel-labs/*`, Anthropic,
Microsoft, and first-party vendor skills, remain review candidates rather than
source-wide approvals.

**Blocked by default** (require explicit human review before install):

- Unknown community authors
- Skills shipping executable scripts (read every script before approval)
- Skills requesting outbound network access
- Skills that touch credentials, fan data, payments, or artist accounts

**Pre-install checks** (per `find-skills` SKILL.md): inspect install count, source reputation, GitHub stars, and the Snyk/Socket risk badges shown by `skills add` before accepting. Read every bundled executable, outbound network operation, credential instruction, and mutation surface. Never install a source without an exact `--skill` selector.

**Telemetry**: every `npx skills` invocation must run with `DISABLE_TELEMETRY=1` and `DO_NOT_TRACK=1`. These are also set in `.claude/settings.json`'s `env` block, so any agent shell inherits them by default.

**Install scope**: install project-scoped copies for both supported resolvers (`--agent claude-code codex`) so Claude and Codex execute the same reviewable instructions. Avoid `--global`/`-g` for repo-relevant skills.

**CLI mutation safety**: treat `skills check` and `skills update` as writes. Do not run them during read-only analysis. Do not use `skills add <source> --help`; that form has performed a broad install in production CLI versions. Snapshot `git status --short` and `skills-lock.json` before every install/update, then inspect the diff and remove unexpected skills immediately.

### Jovie Overrides for Installed Vercel Skills

Jovie canon always wins over third-party guidance. Apply these overlays whenever the installed Vercel skills trigger:

- **AI SDK**: inspect the versions already declared in `apps/web/package.json` and use the matching bundled docs/source. Do not install or upgrade `ai`, provider packages, or model IDs unless the task explicitly includes dependency work. Route application calls through `apps/web/lib/ai/sdk.ts` so leak guards remain active; preserve the existing gateway, model-selection, cost, and eval contracts.
- **React performance**: use TanStack Query and Jovie's server contracts instead of introducing SWR. Require baseline and same-method remeasurement through `jovie-performance-hardening` for performance claims. Do not add inline hydration scripts or `suppressHydrationWarning` without satisfying CSP, hydration, and no-layout-shift tests. Cross-request caches must be tenant-safe and may not hold mutable request state.
- **React composition**: treat boolean-prop guidance as an API-design heuristic, not a ban. Status, capability, accessibility, and controlled-state booleans remain valid. Use explicit variants or compound components only when they reduce invalid combinations or clarify a reusable public API. `DESIGN.md` and `design-canonical` remain authoritative for UI behavior and taste.

The approved Vercel Labs allowlist is enforced by `pnpm run skill-governance:check`: `ai-sdk`, `vercel-react-best-practices`, and `vercel-composition-patterns`. Updating the allowlist requires reviewing the exact source and updating its guard tests in the same change.

Rule-level coverage and explicit rejects live in
[docs/agent-context/vercel-agent-skills-coverage.md](../../docs/agent-context/vercel-agent-skills-coverage.md).
Direct-install deny: `vercel-cli-with-tokens`, `deploy-to-vercel`,
`react-native-skills`, unscoped `react-view-transitions`, `writing-guidelines`
as a product skill, `web-design-guidelines` as a parallel skill, and
`vercel-optimize` as a second performance executor. Current reviewed Markdown
from the latter four is available through `vercel-ecosystem`; it preserves
canonical design, voice, deployment and performance ownership. Read
[the ecosystem guide](../../docs/agent-context/vercel-ecosystem.md) first.

The same router exposes the official `vercel/vercel-plugin` platform catalog
and [Next.js](https://github.com/vercel/next.js) workflows on demand. It imports no plugin hooks, MCP
configuration or executable scripts. Dependency APIs come from the affected
application's installed docs. Observability Plus enablement and new paid
services remain Tim-gated; authorized reads of already enabled metrics are
allowed and must not be rejected as new spending.

`node-runtime-freshness.yml` is the existing registered update owner. It updates
admitted packs and pinned handbooks, discovers changed/new upstream catalogs,
and routes unknown capabilities or risky deltas through its existing repair
path. Do not create another watcher or run source-wide automatic installation.

**Product-surface separation**: external Agent Skills are an engineering-time tool only. They MUST NOT be exposed to artists, fans, or any user-facing Jovie surface. Artist-facing AI workflows are built as Jovie product features and tracked in Linear, not installed from the open ecosystem.

## Performance Optimization Loop

`/perf-loop` runs an autonomous optimization loop that measures, experiments, and keeps only improvements. It must follow `.claude/skills/jovie-performance-hardening/SKILL.md`: baseline first, one hypothesis family per iteration, re-measure with the same method, and keep only validated wins. State is persisted to `.context/perf/` for resume capability. The skill uses `perf:loop` (performance-optimizer.ts) as its measurement primitive.

Chief/default/CFO/Founder OS/Code Orchestrator profiles must not implement performance changes directly. They create a HUD/delegation manifest and dispatch a coder/performance agent with `JOVIE_AGENT_PROFILE=coder`.

Runtime: ~30–50 minutes for a full run (4–10 iterations with builds).

## Parallel Multi-Chunk Swarms

The `/swarm` skill handles **Linear-driven** parallel agent dispatch. For ad-hoc multi-chunk work (design-system migrations, large mechanical refactors) that does not require Linear issues, use the ruflo-coordinated pattern documented in [`.claude/rules/swarm.md`](.claude/rules/swarm.md) instead.

## QA Authentication

When running Playwright QA against local Jovie, agents **MUST** use the built-in dev auth bootstrap. See `.claude/rules/auth.md` → "QA Authentication" for the canonical local flow. Do not use `/browse`.
