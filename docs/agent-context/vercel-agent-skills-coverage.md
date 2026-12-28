# Vercel agent-skills coverage map

Owner: engineering. JOV-16937. Reviewed: 2026-12-07.
This supersedes the September JOV-6188 assessment. Exact source refs, directory
hashes and dispositions are in `scripts/skill-packs/catalogs.json`; admitted
source pins, content hashes and update scopes are in
`scripts/skill-packs/packs.json`.

Read [the ecosystem guide](vercel-ecosystem.md) through the shared
`vercel-ecosystem` skill before loading upstream guidance. That guide owns
Jovie's task, version, credential, deployment, design and spending overrides.

## Requested repository: every current skill

| Upstream directory | Disposition | Canonical Jovie entry |
|---|---|---|
| `react-best-practices` | Keep | `vercel-react-best-practices`, both resolvers |
| `composition-patterns` | Keep | `vercel-composition-patterns`, both resolvers |
| `vercel-optimize` | Adopt investigation guidance | On-demand reference within `jovie-performance-hardening`; no second scanner/collector installation |
| `web-design-guidelines` | Fold into design review | Current pinned handbook; `design-system` first, then `design-canonical`, then `design-review` |
| `writing-guidelines` | Technical docs reference | Pinned local handbook; Jovie voice wins |
| `react-view-transitions` | Named interaction only | On-demand after installed-version and reduced-motion checks |
| `react-native-skills` | Exclude for current stack | SwiftUI iOS and Electron desktop; reconsider for a React Native/Expo project |
| `deploy-to-vercel` | Exclude | Broad staging, generic latest deployment and skipped verification conflict with `/ship` |
| `vercel-cli-with-tokens` | Exclude | Prints token values and greps secret files; use scoped Doppler and official CLI guidance |

The upstream README omits `vercel-cli-with-tokens`; discovery uses actual
`SKILL.md` directories. Exclusions retain reviewed hashes so upstream changes
can be reconsidered.

## Next.js and the rest of Vercel

`vercel/next.js` owns seven current workflow skills: performance, bundle
analysis, the development loop, Cache Components adoption/optimization and
Partial Prefetching adoption/optimization. All seven are available as pinned
references, updated from stable release tags. Framework API knowledge comes
from the affected application's installed `next/dist/docs`; the retired
`vercel-labs/next-skills` source is not installed.

The official `vercel/vercel-plugin` catalog has 41 reviewed top-level entries.
Its 38 nonduplicate entries are available as Markdown references. React,
AI SDK and Eve route to existing canonical skills. This covers platform/CLI,
deployment, CI, cache, tracing, metrics, security, storage, backend, durable
workflows, queues, schedules, sandbox, managed connections and agent guidance.
See the ecosystem guide for exact names, prerequisites and paths.

No native plugin hooks, commands, MCP configuration or executables are imported.
One short router loads relevant references on demand. The `eve` skill and
router are identical on Claude and Codex. Engineering guidance is not copied
into Eve customer-facing agents or subagents; their mounts have separate owners.

## Corrections to the previous assessment

- Older pins do not prove stale content. The incumbent freshness run reported
  React, composition and Eve content unchanged under their tracked paths.
- Current `web-design-guidelines` bundles its handbook. The old mutable-main
  fetch finding no longer applies. Jovie's canonical local handbook is
  independently pinned and update-managed.
- `writing-guidelines` still requests a mutable-main fetch. The ecosystem
  overlay routes to the pinned local writing handbook instead.
- Observability Plus enablement is a Tim-gated spending decision. Authorized
  reads of an already enabled product are allowed. Check actual project access;
  do not infer it from the old audit. Missing route evidence means no invented
  route rankings or savings claims.
- Vendor instructions to provision first, print secrets, source dotenv as shell,
  put credentials in argv, add CI/schedulers, bypass sandbox limits or upgrade
  dependencies do not override Jovie's current scope and policies.

## Existing canonical overlays

React rules retain TanStack Query and existing server contracts. Cross-request
caches preserve tenant and authorization boundaries. Performance claims need
baseline and same-method remeasurement. Inline hydration scripts and
`suppressHydrationWarning` require existing CSP/hydration/layout evidence.
Boolean-prop guidance is a heuristic; capability, accessibility and
controlled-state booleans remain valid. AI SDK calls keep
`apps/web/lib/ai/sdk.ts`, gateway routing, cost controls and eval contracts.

`DESIGN.md`, `design-canonical` and `canon/VOICE.md` remain authoritative.
Uncovered UI checks remain folded through
`.agents/skills/gstack/design-review/references/web-interface-gaps.md`.
Writing style and View Transitions never authorize product-wide changes.

## Inheritance and discovery

The registered Node Runtime Freshness workflow is the update owner. It
refreshes admitted packs by three-way merge, tracks the three official
catalogs and updates the existing UI/writing handbooks. Exact source pins,
local integrity hashes, resolver parity and explicit scopes are checked.
Safe admitted updates proceed through normal CI and merge checks. New names,
removed/changed exclusions, moved paths, conflicts, executable changes and
source errors produce machine review/repair receipts through the same job.
They do not silently activate unknown capabilities.

Roll back by reverting the bump commit. `previousRef` retains the prior pin;
`skill-pack-freshness` is the runtime receipt. Package upgrades and production
adoption keep their separate qualification paths. This does not edit
`PUBLIC_SKILL_REGISTRY`, `SKILL_REGISTRY`, `skills_catalog`, artist chat tools
or the product agent registry.
