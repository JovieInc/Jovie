# apps/should-i-make

"Should I Make": a public calculator for indie artists deciding whether a release will pay back (Next.js on Vercel).

- Owner: gem-ci-repair
- Placement: `monorepo-deploy-unit` (Standalone calculator microsite with its own Vercel project; small enough to share the monorepo toolchain rather than a repo.)
- Events: HTTP requests to its deployment
- Tests: `pnpm --filter @jovie/should-i-make typecheck (no unit tests yet)`
