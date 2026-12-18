# workers/cron-hub

`jovie-cron-hub`: the one Cloudflare cron. It dispatches the registered tasks in `src/tasks.ts` and exposes per-task freshness for the dead-man. Event-driven checks never live here, only jobs no event can trigger. Registered as `worker:cron-hub:cron` in `canon/automation-registry.jsonl`.

- Owner: gem-hostops
- Placement: `monorepo-deploy-unit` (The one shared Cloudflare cron dispatcher for jobs with no event; its own Worker so scheduled tasks survive app outages.)
- Events: `schedule:worker:cron-hub:cron`
- Tests: `node --test workers/cron-hub/src/index.test.mjs`
