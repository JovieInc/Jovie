# Fleet run ledger

One ledger for every agent run (JOV-17527). Before it, run state was spread across nine stores, and nothing could tell a run that died from one still working.

## Tables

- `fleet_runs` has one row per trigger, keyed by `(agent, idempotency_key)`. It holds `state` (`queued | running | succeeded | failed | cancelled | timed_out`), `attempts`, the required `deadline_at`, `cost_usd`, `inference_calls`, `tool_calls`, `parent_run_id` and a nullable `user_id`.
- `fleet_run_events` is an append-only list of `start`, `step`, `finish`, `deadline_exceeded` and `repair_opened` events. Each event's `event_key` is unique per run, so a retried write never double-counts.

`agent_runs` stays the creator-scoped audit for in-product agents.

## Writing

`POST /api/internal/ovie/fleet/runs` takes one event per request. The schema is `jovie.fleet-run/v1`, defined in `apps/web/lib/fleet-ledger/contract.ts`. Use a client rather than calling the route by hand:

- Node: `scripts/lib/fleet-ledger-client.mjs` (`startFleetRun` or `withFleetRun`)
- Python: `scripts/lib/fleet_run_ledger.py` (`start_run` or the `fleet_run` context manager)

```js
import { withFleetRun } from './scripts/lib/fleet-ledger-client.mjs';

await withFleetRun(
  {
    agent: 'pr-swarm',
    idempotencyKey: `pr:${pr}:${headSha}`,
    runKey: `gh:${process.env.GITHUB_RUN_ID}:${process.env.GITHUB_RUN_ATTEMPT}`,
    triggerKind: 'github-event',
    deadlineMs: 30 * 60_000,
  },
  async run => {
    await run.step('review', { inferenceCalls: 1, toolCalls: 4 });
  }
);
```

Run semantics:

- A second start with the same `runKey` is a replay.
- A start with a new `runKey` is a new attempt. After a success it is a `duplicate` instead, and the caller skips the work.
- Steps and finishes must name the current attempt's `runKey`. A write from an older attempt gets 409 `stale_attempt`.

Authentication, in order:

1. GitHub Actions OIDC with audience `jovie-fleet-ledger`. The job needs `permissions: id-token: write`, and the token must come from a JovieInc repository.
2. Production Summer's pinned Vercel OIDC identity.
3. `FLEET_LEDGER_TOKEN` for hosts without OIDC (lanes, paired Macs). Leaving it unset keeps this path closed.

## Deadlines

Each start arms a Vercel Workflow (`apps/web/workflows/fleet-run-deadline.ts`) for that attempt. The workflow is a durable sleep until `deadline_at`, not a sweep. If the attempt is still `queued` or `running` when it wakes, the workflow:

1. marks the run `timed_out`;
2. raises a Sentry alert;
3. opens one `fleet-repair` run, with idempotency key `repair:<run>:<attempt>` and the failed run as its parent.

A late real finish replaces `timed_out` but keeps `deadline_exceeded_at`. A repair run that times out raises an alert and stops; nothing repairs a repair.

If the start cannot arm its deadline, the route answers 503. The client then retries the same start, and the replay arms the deadline again.

## Limits

Limits are set in `FLEET_LEDGER_LIMITS`:

- The request body may be at most 32 KiB.
- A deadline must be between 30 seconds and 7 days away.
- A run accepts at most 2,000 events. Past that, steps get 429; a finish is always accepted.
- Each event's `data` may be at most 8 KiB.

The route shares the fleet ingress rate limit.

## Registry ratchet

Every live entry in `canon/automation-registry.jsonl` declares `ledger.agent`, the agent name it writes as. Entries that predate the ledger are listed in `canon/fleet-ledger-exemptions.json`. That list only shrinks, and `validateLedgerCoverage` (`scripts/lib/fleet-ledger-coverage.mjs`) enforces this; `scripts/lib/__tests__/fleet-ledger-coverage.test.mjs` runs it against the committed registry.
