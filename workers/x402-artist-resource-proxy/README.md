# workers/x402-artist-resource-proxy

Reference config (`wrangler.example.jsonc`) for the x402 artist-resource pilot: a Cloudflare proxy that charges per request for press-kit assets and artist catalog reads in front of staging.jov.ie. It is forked from Cloudflare's x402 proxy template, and `PAY_TO`, `JWT_SECRET` and `ORIGIN_URL` are replaced before any deploy. Not deployed.

- Owner: gem-hostops
- Placement: `monorepo-deploy-unit` (Reference config for the x402 paid artist-resource pilot; a proxy needs its own Worker, payment keys and failure domain.)
- Events: HTTP requests to its deployment
- Tests: `No code yet; the config is the whole unit.`
