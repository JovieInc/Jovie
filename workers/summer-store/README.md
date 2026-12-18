# workers/summer-store

Summer's object store on Cloudflare D1. Its HTTP surface mirrors the six Vercel Blob operations Summer used (get/head, conditional put, delete, prefix list), so `apps/summer/agent/lib/summer-store-client.ts` keeps the same semantics.

- Owner: summer
- Placement: `monorepo-deploy-unit` (D1-backed object store for Summer, recovered into git; its own Worker, database and credentials apart from the Summer agent.)
- Events: HTTP requests to its deployment
- Tests: `node --test workers/summer-store/src/index.test.mjs`
