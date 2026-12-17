# workers/prod-liveness

`jovie-prod-liveness`: a P0 probe outside Vercel, run every minute. jov.ie must answer 200 without `x-vercel-error: DEPLOYMENT_PAUSED`. After consecutive failing minutes it pages every endpoint in `PAGE_URLS`, and it sends one recovery page. Registered as `worker:prod-liveness:cron` in `canon/automation-registry.jsonl`.

- Owner: gem-hostops
- Placement: `monorepo-deploy-unit` (P0 production liveness probe that must run outside Vercel so a paused or down deployment still pages; own Worker and KV.)
- Events: `schedule:worker:prod-liveness:cron`
- Tests: `node --test workers/prod-liveness/src/index.test.mjs`
