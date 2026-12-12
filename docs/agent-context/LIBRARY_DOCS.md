# Library docs first

Owner: Jovie engineering. Reviewed: 2026-12-07. Read before writing code that a
library, its official template or the platform may already do.

## The rule

Before you write a helper, hook, wrapper or loop, check the library's own docs
and templates. If they do it in a few lines, use their way. Ship more only when
ours is meaningfully better, and say why in the PR body (`Docs-first: <why>`)
or on the line (`docs-first-ok: <why>`). ASR-047
(`scripts/anti-slop/docs-first.mjs`) flags the common hand-rolls on lines a PR
adds: debounce or throttle, fetch inside `useEffect`, deep equality, JSON
clone, `Math.random` ids, a timeout that aborts by hand, and manual date
formatting.

## Where the docs are

Resolve the dependency from the application you are editing, then read that
installation's bundled docs. The owning `package.json`, its lockfile and the
installed package determine the version; this page does not copy version pins.
For `apps/web`, use its importer in the root `pnpm-lock.yaml` and follow the
dependency links under `apps/web/node_modules`. The Eve pilot is excluded from
the root workspace: use `apps/eve-pilot/package.json`, its own `pnpm-lock.yaml`
and `apps/eve-pilot/node_modules`. Summer has a separate installation in
`JovieInc/summer-config/apps/summer`; the pilot's version does not describe it.

Bundled docs work without external access. If dependencies are missing, use the
existing [offline-first setup](../../.claude/rules/environment.md) in the owning
workspace. Resolve hoisted packages from that application's directory, rather
than assuming the repository root selects the same version.

| Library | Read first (relative to the owning application) | Then |
|---|---|---|
| Next.js | `node_modules/next/dist/docs/`, `node_modules/next/AGENTS.md` | nextjs.org/docs |
| AI SDK `ai` | `node_modules/ai/docs/` | ai-sdk.dev/docs |
| Eve | `node_modules/eve/docs/README.md` | [Eve skill](../../.claude/skills/eve/SKILL.md), eve.dev/docs |
| TanStack Query, Pacer, Table, Virtual | not bundled | tanstack.com/query, /pacer, /table, /virtual |
| Drizzle ORM | not bundled | orm.drizzle.team/docs |
| Better Auth | not bundled | better-auth.com/docs |
| Stripe SDK | not bundled | docs.stripe.com/api |
| Zod | not bundled | zod.dev |
| date-fns, lodash-es | not bundled | date-fns.org, lodash.com/docs |
| Vercel platform and workflows | [Vercel ecosystem router](../../.claude/skills/vercel-ecosystem/SKILL.md) | vercel.com/llms.txt |

Sites marked "not bundled" usually return 403 to `curl` from cloud sessions.
Use the host's web fetch tool, the matching skill, or a local session. Never
guess an API from memory when the docs are one read away.

## Next.js workflows

The maintained workflow source is
[vercel/next.js/skills](https://github.com/vercel/next.js/tree/canary/skills).
Use the ecosystem router's reviewed entries for `next-dev-loop`,
`next-performance`, `next-bundle-optimizer`, `next-cache-components-adoption`,
`next-cache-components-optimizer`, `next-partial-prefetching-adoption` and
`next-partial-prefetching-optimizer`. Check the installed Next.js docs before
using APIs from these workflows: the upstream default branch is `canary`.
The retired `vercel-labs/next-skills` repository is not an installation source.
Keep Jovie's agent entry points and use the installed docs for API knowledge.

## Templates

Before you scaffold a feature (auth flow, chat UI, checkout, queue worker),
look for the library's official example or the Vercel template for it. Copy
its structure and diverge only where Jovie's rules require it, saying where in
the PR.
