# packages/research

`@jovie/research`: a tiered, cached and capped research router and decision log for Jovie agents (local sources, web sources, gbrain, judge, persisted reports).

- Owner: gem-ci-repair
- Placement: `monorepo-package` (Tiered, cached, capped research router and decision log for Jovie agents; a library and CLI with no deployed runtime.)
- Events: none of its own; it runs inside the units that import it
- Tests: `pnpm --filter @jovie/research test`
