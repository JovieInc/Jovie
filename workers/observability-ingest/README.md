# workers/observability-ingest

Cloudflare Workers that take HMAC-signed observability reports and dispatch repairs (`wrangler.toml`), ingest knowledge (`wrangler.knowledge.toml`), and keep the fleet audit trail in D1 (`wrangler.audit.toml`).

- Owner: gem-hostops
- Placement: `monorepo-deploy-unit` (Signed observability and knowledge ingest plus the fleet audit trail in D1; its own Worker so reports land when the app is down.)
- Events: HTTP requests to its deployment
- Tests: `pnpm --filter @jovie/observability-ingest test`
