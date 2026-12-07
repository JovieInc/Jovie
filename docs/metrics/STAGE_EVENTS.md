# Stage events and stage timings

Rule (canon/OPERATING_SYSTEM.md, Law 2): a pipeline, loop or feature is not done
until every stage it adds is registered in
[`stage-manifest.json`](stage-manifest.json), emits timestamps in the contract
below, and shows up with p50/p95/n in
[`stage-timings-latest.json`](stage-timings-latest.json).

## Contract: `jovie-stage-event/v1`

One row per entity per stage. Stage dwell time is `exitedAt - enteredAt`.

| Field | Type | Meaning |
| --- | --- | --- |
| `schema` | `"jovie-stage-event/v1"` | Contract version. Breaking changes bump it. |
| `entityType` | manifest key | `shipping`, `remediation`, `remediation-repair`, `remediation-writer`, `release`, `release-replay`, `ios-release`, `revenue-funnel`, `summer-turn`, `linear-intake`, `detector-issue`, `automation-run`, `incident`, `board-task`, `design-loop` |
| `entityId` | string | Stable id; the format is declared per entity in the manifest. |
| `stage` | manifest stage id | Must be registered for the entity type. Unregistered stages are rejected. |
| `enteredAt` | ISO-8601 | When the entity entered the stage. |
| `exitedAt` | ISO-8601 or `null` | When it left; `null` while still in the stage. |
| `actor` | string or `null` | Lane, provider, workflow or agent that owned the stage. |
| `outcome` | `advanced`, `completed`, `failed`, `abandoned`, `open` | How the stage ended. |
| `sourceReceipt` | string | URL or receipt id that proves the timestamp. |

Example:

```json
{"schema":"jovie-stage-event/v1","entityType":"shipping","entityId":"JovieInc/Jovie#22315","stage":"queued","enteredAt":"2026-10-20T19:24:47Z","exitedAt":"2026-10-20T19:34:25Z","actor":"codex","outcome":"advanced","sourceReceipt":"https://github.com/JovieInc/Jovie/pull/22315"}
```

## Where events live

No new database. Two paths, both read by the daily
[Shipping SLO Ratchet](../../.github/workflows/shipping-slo.yml):

1. **Derived** (`status: derived`). `scripts/lib/stage-collect.mjs` reads durable
   receipts each run (GitHub PR timelines and check rollups, Staging/Production
   Controller jobs, LogYourBody iOS Release Loop jobs, Linear issue history) and
   `scripts/lib/stage-derive.mjs` turns them into events. Re-deriving a 29-day
   window every day is the backfill: history exists from the first run.
2. **Pushed** (`status: pushed`, `kind: events` sources). A producer that sees
   stages GitHub cannot see publishes a rolling 28-day NDJSON file of contract
   rows at the source URL in the manifest. Invalid rows are counted as
   `rejected` in the snapshot, never silently kept or dropped.
   A GitHub Actions producer instead names an `artifact` (`<name>/<file>`):
   the collector lists that artifact's non-expired uploads in the window,
   downloads up to 60 spread evenly across it (`gh run download` through the
   budgeted client), and dedupes rows by entityType, entityId and stage. A
   source whose artifacts are listed but none readable is a failure, not an
   empty success.
   Privacy-bound producers (revenue funnel) publish only pre-aggregated
   `{entities:{<type>:{stages:{<id>:{windows,regression}}}}}` (`kind: timings`).

`scripts/lib/stage-events.mjs` aggregates p50/p95/n per stage and per declared
end-to-end pair over 24h/7d/28d, using completion time for windowing. A
terminal stage has no dwell, so it reports arrivals (`n`), `failed` and
`failRate`.

**Regression flag**: the 7d p95 is compared with the p95 of days 8 to 28. It is
flagged only when both sides have enough samples (10 recent, 20 baseline), the
ratio exceeds 1.25 and the absolute increase is at least 60s. Thresholds live
in the manifest `regression` block.

**Issue closure (`shipping:closed`).** `closed` is the terminal shipping stage: the
Linear issue's first transition to a completed state (Done) at or after the PR's
production verification. `verified` therefore carries the closure lag (verified to Done)
as its dwell, and a verified PR whose issue is still open shows as an open `verified`
stage. Done transitions before verification (manual closes, earlier PRs of a reworked
issue) are ignored.

## Outputs

- `docs/metrics/stage-timings-latest.json` (`jovie-stage-timings-compact/v1`): table committed by the snapshot bot PR.
  `windowFormat` names the compact array fields; `terminalWindowFormat` additionally names `failed` and `failRate`.
- `docs/metrics/shipping-slo-latest.json` gains `stages`
  (`jovie-stage-summary/v1`): coverage, regressions, the five slowest 7d p95
  stages and 7d end-to-end p50/p95/n. The lanes status gist embeds this file as
  its `slo` block, so Ovie Home reads it there without new fetches.

### Data contract for Ovie Home (`slo.stages`)

```ts
type StageSummaryV1 = {
  schema: 'jovie-stage-summary/v1';
  at: string; // ISO time the snapshot was computed
  coverage: { stagesTotal: number; stagesWithData: number; events: number };
  regressions: string[]; // e.g. "shipping:merged.p95", "release:staging->verified.p95"
  slowestP95_7d: { stage: string; p50: number; p95: number; n: number }[]; // seconds
  endToEnd7d: Record<string, { p50: number | null; p95: number | null; n: number }>;
};
```

Show `null` as unknown, never as zero. Freshness is `at`; the snapshot refreshes
daily.

## Registration gate

`node scripts/stage-manifest-check.mjs` (also run by
`scripts/lib/__tests__/stage-events.test.mjs` in the structural CI lane) fails when the
manifest is invalid or a delivery workflow (`controller`, `release`, `deploy`,
`promot*`, `testflight`, `app-store`, `canary`, `rollback` in its file name) is
neither registered under `producers.workflows` nor exempted with a reason.

## Emitter specs for other owners

### Lanes worker (`scripts/lanes/**`)

Append contract rows to a rolling NDJSON file and publish it as
`stage-events.ndjson` in the existing lanes status gist (same writer, same
PATCH as `lanes-status.json`). Keep 28 days, drop older rows, cap at 8 MB.
Live emitter: `scripts/lanes/stage_events.py` via `lanes-stage-feed`. The five
shipping-critical stages below are **pushed** (Law 2 closed): collector reads
them, and `stage-timings-latest.json` already reports p50/p95/n (gate-seat and
gate are active shipping-slo regressions).

| Stage | entityType / entityId | enteredAt | exitedAt | Source |
| --- | --- | --- | --- | --- |
| `shipping:worker-start` | `shipping` / `JovieInc/Jovie#<pr>` once the run has a PR, else `JOV-<n>` | ledger receipt `startedAt` | receipt `endedAt` | `runs/ledger.jsonl` issue receipt (`kind` issue) |
| `shipping:gate-seat` | `shipping` / `JovieInc/Jovie#<pr>` | adopt receipt `startedAt` | `startedAt + gateWaitS` (no seat: `endedAt`, outcome `abandoned`) | `runs/ledger.jsonl` (`kind` adopt) |
| `shipping:gate` | `shipping` / `JovieInc/Jovie#<pr>` | `startedAt + gateWaitS` | receipt `endedAt` (`advanced` landing/verified, `failed` held/timeout) | `runs/ledger.jsonl` (`kind` adopt) |
| `shipping:outcome-receipt` | `shipping` / `JOV-<n>` | lifecycle comment that owes `outcome` | outcome lane records the receipt (`advanced` pass, `failed` fail, `abandoned` no receipt) | `runs/ledger.jsonl` (`kind` outcome-verify) |
| `remediation:repair-start` | `remediation` / `JovieInc/Jovie#<pr>@<first 12 chars of the red head sha>` | fix-red receipt `startedAt` | receipt `endedAt` | `runs/ledger.jsonl` (`kind` fix-red) |

Red-to-green dwell per red head SHA is also split by who greened it (red-repair admission, 2026-11-12): `remediation-repair` when a `lane-fix-<kind>` label landed between red and green, `remediation-writer` when none did. Both are derived from the same `github-pr` receipts as `remediation` (stages `red`, `green`); a truncated timeline stays unsplit.

| `incident:undetected` | `incident` / `<host>:<condition key>#<generation>` | last proof of life: the probe's last pass (`probe-red:*`) or the receipt's mtime (`automation-silent:*`) | doctor raised the condition | `runs/incidents.jsonl` `detected` |
| `incident:unfiled` | same | condition raised | Linear issue filed or reopened (first tick doctor.json `issues[key]` holds an open id) | `runs/incidents.jsonl` `filed` |
| `incident:open` | same | issue filed (raise time when never filed) | doctor read the condition cleared (`null` while open) | `runs/incidents.jsonl` `cleared` |
| `incident:cleared` | same | terminal, `completed` | | |
| `board-task:posted` | `board-task` / hub task id | `postedEpoch` | `claimedEpoch` (claim latency) | `runs/board-intake.jsonl` `claimed` |
| `board-task:running` | same | `claimedEpoch` | `closedEpoch`; `completed` for done, `failed` for failed | `runs/board-intake.jsonl` `done`/`failed` |
| `board-task:closed` | same | terminal; `failRate` = 1 - success rate | | |

Incidents: per doctor condition, time to detect (`undetected`), time to file
(`unfiled`) and time to fix and verify (`open`). The same Linear issue's claim,
PR and merge split is the `detector-issue` entity below; join on the issue the
condition key names (`Symphony doctor: <key> (<host>)`). `actor` = `doctor` for
incidents and `lanes:<kind>` for board tasks; `sourceReceipt` =
`doctor:<host>:<key>:<generation>` or `board-intake:<task id>`.

`actor` = provider (`codex`, `claude`, ...). `outcome`: `advanced` when the run
produced a PR or a push, `failed` for `failed`/`provider-error`/`fix-no-change`
verdicts. `sourceReceipt` = `lanes-ledger:<runId>`. Backfill: emit rows for
every ledger receipt in the last 28 days on the first publish.

### summer-config (Summer)

Live since 2026-10-20 23:52Z at
`https://summer.jov.ie/runtime/v1/summer-stage-events.ndjson`, registered as
`summer-stage-feed.url`. `model-turn`, `action` and `outcome` are `pushed`;
`event` stays `spec` until the feed emits ingress rows, so the tracked
end-to-end pair is `model-turn->outcome`. The terminal `outcome` stage reports
`failed` and `failRate` per window (first read 2026-10-21: 22 turns, 15
failed, pre-fix; fixed in summer-config #270).

| Stage | Timestamp |
| --- | --- |
| `summer-turn:event` | ingress receipt time (`summer-shadow/receipts/<key>.json`) |
| `summer-turn:model-turn` | model call start for the turn |
| `summer-turn:action` | first tool/action dispatch |
| `summer-turn:outcome` | terminal receipt (`summer-shadow/terminal/<key>.json`) |

`entityId` = `<conversation>:<turn>`, both hashed by summer-config. `outcome` on the terminal row: `completed`,
`failed` or `abandoned`. Backfill from the existing receipt blobs.

### Ordinary-fleet pickup (`summer-pickup`, JOV-16952)

Live emitter: summer-config `apps/summer/agent/lib/summer-stage-feed.ts`
`pickupRows`, derived from the ordinary WorkOrder ledger
(`summer-company/ordinary-work/*.json`) during the same feed rebuild — no new
cron; rows appear when the ledger record itself changes. `entityId` =
`<issue>@<first 8 chars of the workKey>` (one WorkOrder per acceptance
episode). WorkOrders forbid spend, outbound and credential changes, so founder
taste/spend/secrets decisions never enter this chain by construction.

| Stage | Timestamp |
| --- | --- |
| `summer-pickup:admitted` | WorkOrder `firstAdmittedAt` until `workerAcceptedAt` (a worker accepted the lease) |
| `summer-pickup:human-gate` | the WorkOrder escalated after admission (`status: escalated`); execution left the autonomous path |
| `summer-pickup:served` | terminal: the WorkOrder's `mergeSha` observed in the production tip (`status` deployed/verified/completed); reports arrivals |

`summer_pickup_share` (7d) = served `summer-pickup` entities / org merged+served
PRs (the `shipping` entity's production-verified count). Published daily in
`docs/metrics/shipping-slo-latest.json` → `throughput.summerPickupShare`
(`{ share, pickedUp, shipped }`) next to `mergesPerDay`, by
`scripts/lib/stage-events.mjs` `summerPickupShare`. Null while the feed has no
served entities in the window — unknown is never rendered as zero.

### Detector issue loop (`detector-issue`, summer-config)

Live emitter: summer-config `agent/lib/detector-loop.ts`. It writes one create-only
marker per stage, `summer-company/stage-events/detector/<month>/<JOV-n>/c<cycle>/<stage>.<class>.<ms>.json`,
and the same Summer stage feed turns those markers into rows. Detector issues are routed
model-free from the Linear webhook, dispatched as leased mesh board tasks (or one
founder card for reserved items), and close only on the detector's own `cleared`
receipt.

| Stage | Timestamp |
| --- | --- |
| `detector-issue:filed` | issue created by the doctor or capacity tracker (reopen: the reopen time) |
| `detector-issue:owned` | first board claim, lane start (In Progress), or founder card for reserved items |
| `detector-issue:pr` | first In Review or Merging |
| `detector-issue:fixed` | merge (Merging, Validating or Done) or board task `done` for an ops fix |
| `detector-issue:verified` | Done with the detector's `🤖 doctor: cleared` comment |

`entityId` = `JOV-<n>#<cycle>`, `actor` = `detector:<class>`. Per-class p50/p95 and
the counts that must stay at 0 (`unownedPastSla`, `agedPastFixSla`) are at
`https://summer.jov.ie/runtime/v1/detector-loop.json`, refreshed every 10 minutes.

### Controller replay (`release-replay`)

Live emitter: `.github/scripts/controller-quota-replay.mjs` (workflow
`controller-quota-replay.yml`, on Staging/Production Controller completion).
It replays only transient failures (GitHub quota, 5xx, network, runner loss)
of controller attempt 1 for the generation at current main, before any
Production Release job started, by rerunning the exact source CI run (a
controller rerun is refused at authorization), up to CI attempt 3, after
waiting for the token's quota reset or 2^(attempt-1) x 120s. Rows go to the artifact
`release-replay-receipts/stage-events.ndjson`, next to `decision.json`.

| Stage | Timestamp |
| --- | --- |
| `release-replay:blocked` | the failed attempt's `updated_at`; exits at the decision. `outcome` `advanced` (replayed), `abandoned` (not transient, manual rerun, post-mutation, superseded, or prod already on main) or `failed` (CI attempt/wait cap, rejected rerun) |
| `release-replay:replayed` | the accepted `gh run rerun` request for the source CI run |

`entityId` = `<workflow file>#<run id>@<attempt>`. The source is an artifact
(see "Where events live").

### Claim checkout dogfood (`claim-dogfood`)

Live emitter: `scripts/claim-dogfood-report.mjs stage-events` (workflow
`claim-checkout-dogfood.yml`, after every successful Staging Controller and
after Golden Path Nightly). Rows go to the artifact
`claim-dogfood-receipts/stage-events.ndjson`.

| Stage | Timestamp |
| --- | --- |
| `claim-dogfood:wait` | triggering run's `updated_at` (staging deploy done) to job start; omitted for manual dispatch |
| `claim-dogfood:setup` | job start to app server ready (Neon branch, migrations, build); `failed` when the journey never starts |
| `claim-dogfood:journey` | browser journey start to finish; `completed` (green) or `failed` (red) |

`entityId` = `claim-checkout-dogfood#<run id>@<attempt>`. Like `release-replay`,
the source is an artifact, so it reaches stage timings once the collector reads
artifact sources.

### Automation liveness (`automation-run`)

Live emitter: `scripts/automation-liveness.mjs` (workflow
`automation-liveness.yml`) writes `automation-run:started` and
`automation-run:finished` rows for every registered automation whose receipt
carries both timestamps, into the artifact
`automation-liveness-receipts/stage-events.ndjson`.

| Stage | Timestamp |
| --- | --- |
| `automation-run:started` | run start from the automation's receipt |
| `automation-run:finished` | terminal receipt; `outcome` `completed` or `failed` |

`entityId` = `<automationId>@<runRef>` (`automationId` from
`canon/automation-registry.jsonl`). Rows without real timestamps are never
emitted. The collector reads the artifact source (see "Where events live").

### LogYourBody release loop

`ios-release:released` needs the App Store release time, which GitHub cannot
see. Publish NDJSON rows with `entityId` = `JovieInc/LogYourBody@<sha>` and
`enteredAt` = App Store Connect release date from
`ios-app-store-approved-release.yml`, then set `lyb-stage-feed.url`.

### Revenue funnel (apps/web)

Funnel timings come from the database (`acquisition_journeys.captured_at`,
`users.created_at`, `user_profile_claims.claimed_at`, `checkout_initiated` in
`server_analytics_events`, first paid `billing_audit_log` row). Only aggregates
may leave the app. The `revenue-funnel-timings` source expects
`GET https://jov.ie/api/cron/stage-timings` (CRON_SECRET) to return the
`kind: timings` shape above. Adding that cron route needs approval under the
infra guardrail; it is tracked as a gap issue until then.

`pending-verification`, `claim-verified` and `claim-rejected` are branch stages
off `paid` for high-reach artist claims. They are not steps in the linear
funnel. The app records them in `acquisition_journey_stages`, and the admin
artist-offer funnel report (`branches[]`) already returns their counts and
p50/p95.

### Local advisory review (`local-review`)

The local hook appends `jovie-stage-event/v1` rows to
`${XDG_STATE_HOME:-~/.local/state}/jovie-warden/stage-events.ndjson`
(`WARDEN_OBSERVATION_DIR` overrides). CI exits before review or telemetry.
The existing stage-event parser/aggregator produces local `stage-timings-latest.json`
with n/p50/p95/coverage; `localReview` adds outcomes, completions, reuses and
missing model/cost/result counts. This source is not a published fleet metric.

`decision` times identity/routing; `review` times actual Warden attempts;
`finished` embeds the versioned observation binding mode/base/head/staged tree,
diff/context/policy/model config digests, timestamps, route/reason and outcome.
Whole non-ignored context is hashed; dependency-aware reuse is unsupported.
Exit status alone never proves a clean review, findings count, model or cost.

The published `@sentry/warden@0.54.0` CLI's `--json` emits finalized chunks and a
trailing summary (`dist/cli/main.js`, `dist/cli/output/jsonl.js`). `reviewCompleted`
and reuse require complete chunks for every configured built-in skill, no skips/
errors/failed hunks/extractions, a consistent summary, identical identity and exit
0 or 1. Replay preserves original output/strict exit and records `skipped` plus
`reusedFrom`. Unknown/partial/over-1-MiB output and remote/unknown skills cannot
qualify. Requested model selectors require observed token usage; provider identity
(`modelActuallyAttempted`) and billing cost (`knownCostUsd`) stay null.
`runtimeReportedCostUsd` is a runtime accounting estimate, populated only when
scan/auxiliary component usage and chunk-to-summary arithmetic agree. Local skill
overrides and any potentially enabled external service memory disable reuse.
PATH Warden installs also disable reuse: their launchers do not bind imported
distribution files or bundled policy. Reuse is limited to the pinned npm lane.
The known optional source-snippet schema is validated with the finding.
The supported chunk-v1 contract is validated; a PATH CLI version is not attested.
Telemetry I/O never changes hook results. Node owns the
portable deadline/process-group cleanup; timeout/interruption stay advisory.
