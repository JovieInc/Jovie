## Always Be Shipping

When a native merge queue is confirmed empty and open PRs or qualified backlog
remain, the existing Gem throughput check automatically investigates. It reports
the affected heads and next action without changing holds, drafts or queue order.

## Load context on demand

Read scoped rules before edits. Load context on demand; use `rg`, expand
reads when needed.
[More context](../../docs/agent-context/README.md).

| Task | Read |
|---|---|
| Goals | [TRUTH](../../canon/TRUTH.md), [FLEET](../../canon/FLEET.md#current-bottleneck) |
| Libraries | [docs first](../../docs/agent-context/LIBRARY_DOCS.md) |
| Vercel/React | [skills](../../.claude/skills/vercel-ecosystem/SKILL.md) |
| Environment/tooling | [environment](../../.claude/rules/environment.md) |
| TS/React, boundaries, prior art | [code-style](../../.claude/rules/code-style.md) |
| DB/migrations | [db](../../.claude/rules/db.md) |
| Auth/Better Auth | [auth](../../.claude/rules/auth.md) |
| Security, billing, entitlements | [security](../../.claude/rules/security.md) |
| External APIs | [external-apis](../../.claude/rules/external-apis.md) |
| Monitors, watchers, polling, crons, heartbeats | [watchers](../../.claude/rules/watchers.md) |
| UI/design | [INV→code](../../docs/design-system/INVARIANTS_TO_CODE.md), [DESIGN](../../DESIGN.md), [ui](../../.claude/rules/ui.md) |
| Shell sidebar flat rail (Jovie + Ovie) | [shell-ia](../../docs/design-system/shell-ia.md#flat-sidebar-rail-jovie--ovie) — state slot + target x/y before edits |
| Marketing pages (fully static) | [marketing guide](../../docs/marketing/AGENT_GUIDE.md) |
| Writing/copy | [writing contract](../../docs/writing/SURFACE_COVERAGE.md) |
| Strategy (pricing, tiers, delegation) | [private strategy canon](../../canon/strategy/README.md) |
| Tests/coverage | [testing](../../.claude/rules/testing.md) |
| PR, CI, merge, deploy | [flow](../../docs/PR_FLOW.md), [queue](../../.github/MERGE_QUEUE.md), [protection](../../.github/BRANCH_PROTECTION.md), [release](../../.claude/rules/release.md) |
| iOS/macOS | [ios](../../.claude/rules/ios.md) / [macos](../../.claude/rules/macos.md) |
| Skills | [gstack](../../.claude/rules/gstack.md) |
| New fact (price, limit, copy) | [owner first](../../.claude/rules/source-of-truth.md): `canon/sources-of-truth.json`; derive, never copy |

Other: ci-branching, event-driven, infra, linear, motion,
pr-stacking, swarm, anti-slop, rate-limits, investor-deck, hermetic-ci.
Domain canon: [index](../../canon/README.md). API/cron/webhook:
[AI_AGENT_GUIDE](../../docs/AI_AGENT_GUIDE.md). Codex: [CODEX](../../CODEX.md).
