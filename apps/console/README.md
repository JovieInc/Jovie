# apps/console

Internal operator console. Today it serves the taste inbox (`/taste-inbox`) and its API routes.

- Owner: gem-ci-repair
- Placement: `monorepo-deploy-unit` (Internal operator console (taste inbox) with its own Next.js deploy; shares the monorepo toolchain, so it is a deploy unit, not a repo.)
- Events: HTTP requests to its deployment
- Tests: `pnpm --filter @jovie/console test`
