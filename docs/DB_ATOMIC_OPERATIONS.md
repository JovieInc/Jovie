# Short atomic database operations — JOV-6269

Tracking: DB-AUDIT-20260913/04. `runAtomicDbOperation` evolves the audited rollback boundary; JOV-6267's pinned identity helpers remain intact.

| Certified path | All-or-nothing invariant | Injected boundaries |
| --- | --- | --- |
| Admin waitlist approval | Old profile unclaimed, target claimed, entry invited, audit inserted, user approved, token persisted, deduplicated invite job queued | After each of 7 writes |
| Admin waitlist revocation | Profile unclaimed, entry/token revoked, audit inserted, user access removed | After each of 4 writes |

[Real Postgres proof](../apps/web/tests/integration/atomic-operation.test.ts) calls production helpers against temporary fixture tables, compares full snapshots at every failure boundary, then verifies success and repeated-request reconciliation. It proves rollback, local identity/timeout cleanup and SQL cancellation. Fixture tables do not certify production RLS roles or schema constraints.

The isolated Neon certification job runs this file. That job publishes a transaction-pooled `DATABASE_URL`, and PgBouncer transaction mode cannot keep temporary tables or show that transaction-local settings were cleared. The test opens the same ephemeral branch on its direct endpoint (the pooler host with `-pooler` removed, the same rewrite migrations use) with one session. That session still does not certify the application WebSocket pooler.

Run locally against a disposable loopback Postgres database named `jov6269_atomic`:
`ATOMIC_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:55469/jov6269_atomic pnpm --filter @jovie/web exec vitest run --config=vitest.config.ci.mts tests/integration/atomic-operation.test.ts`.

Authentication/admin authorization precedes entry; cache invalidation follows commit. The existing ingestion job commits with the invite token, has a unique dedup key, and invite delivery uses a token-derived provider idempotency key in [email-jobs.ts](../apps/web/lib/waitlist/email-jobs.ts). Reconcile entry/token/job state after an ambiguous commit; delivery is not exactly once.

Retries use the existing 40001/40P01 classifier, at most three whole attempts under one deadline. Local statement/lock/idle limits bound SQL; the pre-commit deadline check rolls back late callbacks. Acquisition and cancellation/cleanup budgets remain JOV-3775's boundary, not a promise that a rejected JS timer stops SQL.

Ship now: certify these two workflows with the existing API timeout cap. Re-evaluate when another multi-statement invariant changes or measured timeout failures appear; then require write-boundary proof or revise measured workload budgets under JOV-3775.

Rollback: revert this application commit; no migration or credential change. Merge, deployed build and observed runtime proof belong on JOV-6269/its PR after independent qualification; a draft and local tests are not deployment evidence.

## JOV-8527 deadline budgets

| Workload | Total | Checkout cap | SQL cap | Lock cap | Commit or rollback cap |
| --- | ---: | ---: | ---: | ---: | ---: |
| Interactive API and atomic operations | 5 s | 2 s | 8 s shared ceiling, clipped to remaining time | 1 s | 500 ms |
| Interactive dashboard reads | 8 s | 2 s | 8 s shared ceiling, clipped to remaining time | 1 s | 500 ms |
| Maintenance schema and connection probes | 15 s, 10 s for startup validation | 15 s | 8 s shared ceiling, clipped to remaining time | 2 s | 1 s |

The current 5 s and 8 s request limits and 15 s cold-start allowance set the initial total budgets. The 2 s interactive checkout cap leaves time for SQL in the 5 s budget and needs production measurement. Checkout and SQL respect the configured pool ceilings. SQL reserves up to one quarter of the remaining budget for cleanup, capped at the workload's cleanup allowance. PostgreSQL 17 and newer also enforce a transaction deadline. Older servers get a fresh statement limit before each statement in a scoped multi-statement transaction. A wedged transaction is discarded at its cutoff.

Explicit read retries share one deadline across attempts. Certified writes retain full-transaction SQLSTATE 40001/40P01 retry under JOV-6269. Transport and uncertain commit failures remain single-attempt and require durable reconciliation under JOV-6046. Table and column existence probes and startup connection validation stay single-attempt. The mixed `withDb` callback and quarantined session setup also stay single-attempt because they can perform writes or session changes. The homepage featured-creator health check and its fallback helpers retain their separate promise timers.

On disposable PostgreSQL 17.12, unscoped `pg_sleep(3)` completed in 3.085 s. The WebSocket pool certification requires SQLSTATE 57014 under the scoped deadline, an idle pooled connection after rollback, and identical effective settings before and after repeated requests. The direct control read `statement_timeout`, `lock_timeout`, and `idle_in_transaction_session_timeout` as 0. These are local observations. The corresponding deployed pool values and latency distribution still need an exact-build production readback for JOV-3775.

Ship the initial budgets with the pool defaults as the rollback point. Re-evaluate when production checkout or cleanup timing shows material false timeouts. Compare checkout and transaction latency by workload, then adjust the affected cap or revert this change if the scoped deadline causes regressions.
