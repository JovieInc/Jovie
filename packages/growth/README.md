# packages/growth

Growth math: funnel state, the channel ladder policy (`decide`), and marginal CAC and price helpers.

- Owner: symphony-release
- Placement: `monorepo-package` (Growth funnel, channel policy and pricing math shared by growth tooling; a pure library with no process of its own.)
- Events: none of its own; it runs inside the units that import it
- Tests: `pnpm --filter growth test`
