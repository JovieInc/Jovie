---
name: vercel-ecosystem
description: Use when writing, reviewing, optimizing or updating Jovie's Next.js, React, Vercel, AI SDK or Eve engineering stack, or when a probe, canary or agent gets an unexpected 429, 403 or 401 from jov.ie or staging (Vercel firewall, bot protection challenge, Security Checkpoint, Deployment Protection). Route to current official guidance with Jovie's architecture and installed-version contracts.
---

# Vercel ecosystem

Read `docs/agent-context/vercel-ecosystem.md` before selecting an upstream
reference. Resolve paths from the repository root. Load only the entry for the
current task and the references it needs; never preload the catalog.

0. For an unexpected 429, 403 or 401 from a Jovie host, read
   `docs/agents/vercel-platform.md` first and check live firewall and
   protection config before code.
1. Identify the affected application and its installed dependency versions.
   Read `docs/agent-context/LIBRARY_DOCS.md` and the matching bundled docs.
2. Reuse the canonical `vercel-react-best-practices`,
   `vercel-composition-patterns`, `ai-sdk` or `eve` skill when applicable.
3. For Next.js performance, bundle analysis, development, Cache Components or
   Partial Prefetching, select the named workflow in the ecosystem guide.
4. For Vercel platform work, select the matching CLI, deployment, caching,
   observability, security, storage, agent or backend reference in that guide.
5. Apply Jovie's explicit overrides before the upstream procedure. Engineering
   references do not authorize provisioning, paid products, credential access,
   outbound communication, framework upgrades or a broader implementation.
6. Verify the requested outcome using the existing repository checks and
   runtime evidence. A skill update is not evidence of a runtime upgrade.

Use the existing `scripts/skill-packs/freshness.mjs` workflow for source updates.
Review additions from `scripts/skill-packs/catalogs.json` through its existing
repair path. Do not add a second updater or install all upstream packages.
