# Count-only captain baselines

Each captain adds **only** `links.sql`, `profiles.sql`, `library.sql` or
`presence.sql` in its own reviewed PR. Use one plain SELECT, one row, one or
more numeric aggregate projections. Each needs an explicit `AS` alias in
lowercase snake_case (48 characters maximum). Supported: COUNT, SUM, AVG,
PERCENTILE_CONT and PERCENTILE_DISC, including FILTER. Use unquoted identifiers,
no comments, CTEs, grouping, window functions, set operations or psql commands.

Review every projection and its inputs. Reject individual values, encoded
identifiers, sensitive cohorts, dimensions, unsafe functions and expensive
scans. The shape check cannot prove the meaning of a number. Queries use
`prod-read.mjs`'s direct read-only transaction and statement guard. A later
slice should move source tables behind reviewed `metrics.captain_*` count-only
views; this job creates no views, roles or credentials.

Fleet runs **Shipping SLO Ratchet** daily, or dispatches it on `main` with
`captain_baselines_only=true`. No files yet means no snapshot. After the
protected snapshot PR lands, read `docs/metrics/captain-baselines-latest.json`
or its append-only sibling `captain-baselines-ledger.ndjson`. Each entry has
a UTC `timestamp` and flat `<captain>.<alias>` keys, e.g. `links.total_count`.
Missing, stale or null counts are unknown, not zero. On failure Fleet gets one
fingerprinted Linear issue. Never copy raw results into logs or issues.

The same job writes the growth-loop sprint scoreboard (JOV-17766):
`docs/metrics/sprint-scoreboard-latest.json` and its append-only
`sprint-scoreboard-ledger.ndjson`, built by `scripts/metrics/sprint-scoreboard.mjs`.
Each row carries `value`, `source` and `measuredAt`; a row without a producer
has `value: null` and an `unknown` reason, never zero.
