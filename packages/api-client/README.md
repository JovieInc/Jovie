# packages/api-client

The one way to call a third-party API: a shared host budget, priority reserves, pacing, bounded retries that honor resets, a per-credential circuit breaker, ETag/TTL caching and in-flight coalescing. Workflows use `node packages/api-client/cli.ts gh --priority <p> -- <args>` instead of calling `gh` directly.

- Owner: gem-ci-repair
- Placement: `monorepo-package` (The one third-party API client (budgets, retries, breaker, cache) imported by apps, workers, scripts and workflows.)
- Events: none of its own; it runs inside the units that import it
- Tests: `pnpm --filter @jovie/api-client test`
