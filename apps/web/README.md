# apps/web

The Jovie product: jov.ie and staging.jov.ie (Next.js on Vercel). Every Jovie product surface extends this shell (`canon/product-surfaces.json`). Read `AGENTS.md` first.

- Owner: symphony-release
- Placement: `monorepo-deploy-unit` (The Jovie product shell: jov.ie and staging.jov.ie on Vercel. Code repair by gem lanes; runtime, release and rollback by the production controller.)
- Events: HTTP requests to its deployment
- Tests: `pnpm run test:web (Doppler-wrapped), or pnpm --filter @jovie/web test`
