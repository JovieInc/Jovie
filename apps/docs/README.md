# apps/docs

Public help and docs site at docs.jov.ie (Next.js on Vercel).

- Owner: gem-ci-repair
- Placement: `monorepo-deploy-unit` (docs.jov.ie is a separate Vercel deploy with its own build and ignore rules; it reuses the monorepo toolchain and shared packages.)
- Events: HTTP requests to its deployment
- Tests: `pnpm --filter @jovie/docs test`
