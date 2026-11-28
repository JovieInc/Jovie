# Library docs first

Owner: Jovie engineering. Reviewed: 2026-11-28. Read before writing code that a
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

Docs bundled in `node_modules` match the installed version exactly and work in
cloud sessions, where the network proxy blocks most docs sites. Read those
first. Run `pnpm install` if `node_modules` is missing.

| Library (version in apps/web) | Read first | Then |
|---|---|---|
| Next.js 16.4.5 | `node_modules/next/dist/docs/`, `node_modules/next/AGENTS.md` | nextjs.org/docs |
| AI SDK `ai` 7.0.173 | `node_modules/ai/docs/` | ai-sdk.dev/docs |
| Eve (apps/eve-pilot pins 1.0.0) | `node_modules/eve/docs/` | the vercel:eve skill |
| TanStack Query 5.107, Pacer 0.24, Table 9, Virtual 3 | not bundled | tanstack.com/query, /pacer, /table, /virtual |
| Drizzle ORM 0.45.4 | not bundled | orm.drizzle.team/docs |
| Better Auth 1.7.25 | not bundled | better-auth.com/docs |
| Stripe SDK 23 | not bundled | docs.stripe.com/api |
| Zod 4 | not bundled | zod.dev |
| date-fns, lodash-es | not bundled | date-fns.org, lodash.com/docs |
| Vercel platform | vercel:* skills | vercel.com/llms.txt (verified to load from cloud sessions) |

Sites marked "not bundled" usually return 403 to `curl` from cloud sessions.
Use the host's web fetch tool, the matching skill, or a local session. Never
guess an API from memory when the docs are one read away.

## Templates

Before you scaffold a feature (auth flow, chat UI, checkout, queue worker),
look for the library's official example or the Vercel template for it. Copy
its structure and diverge only where Jovie's rules require it, saying where in
the PR.
