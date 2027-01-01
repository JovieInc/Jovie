# Cost Monitoring & Incident Alerting

> **Question this answers:** "If a deploy lands and starts costing $X/day in unexpected spend, will the system catch it before I notice?"

This document covers the cost-anomaly defense layer. It exists because of a real prior incident where a runaway log/API loop cost ~$12k over 12 days while the founder was unavailable.

## Architecture: Four Layers

| Layer | Mechanism | Coverage | Defense Type |
|---|---|---|---|
| **0** | Vercel spend notifications + `production-continuity.yml` | Budget thresholds and Jovie/Summer availability | Founder-first alert + bounded agent ingress |
| **1** | Provider-native spend controls | All providers | Provider-enforced pause/limit; enforcement semantics and lag vary |
| **2** | `cost-anomaly-gate.yml` | Production event volume | **Alert-only observer** — opens one deduplicated incident |
| **3** | Credentials and spend registry (`ops/registry/`) | Per-provider balance, burn, runway, caps; credential and grant expiry | Daily remediation-sweep filing: expiry at 7d/1d, runway under 14 days, 50/80/100% of a cap, unowned secrets |

Layer 0 composes Vercel's event-driven 50%/75%/100% notifications with a
best-effort five-minute external HTTP probe. GitHub schedules can be delayed or
disabled, so the probe is fallback detection, not a guaranteed immediate page.
Layer 1 is independent of GitHub Actions. Layer 2 declares a 15-minute hosted
schedule, but workflow enablement is an explicit operational step; do not rely
on it as continuous protection until its enabled state and Production secrets
have been verified.

### Spend guard (added 2026-10-30)

`spend-guard.yml` runs hourly with a Vercel token and `scripts/spend-guard.mjs`:
it forecasts the cycle's spend from the trailing 7 complete days, alerts at 50/75/90/100 percent of
the team budget or when the projected pause date is under 7 days away, flags per-project cost
(or builds per hour) above 3x the 7-day baseline with the top resource named, and audits every
project against `ops/registry/vercel-projects.json` (ignored-build policy). 75% and 100% (and a
near-pause projection) still text Tim; 50/90 go to Ovie and the dashboard. Alerts also go to Slack
and the remediation intake (`vercel-spend-guard` fingerprint), which routes to Summer. Allowed
auto-remediation is limited to reversible actions (set an ignored-build command, report a
missing one; throttling branch automation and pausing non-critical crons are planned, not
applied); budgets are never raised.

A guard that cannot read Vercel is a **different event from a breach**, and the two never
share a red (TIM-284). A blind read sets `guard_status=unavailable`, evaluates no threshold,
clears the breach outputs, posts its own Slack message, and files `vercel-spend-guard-unavailable`
for its stated owner, Summer. The run stays red, but on a title that says which event fired, and
the hourly clock keeps running so the rest of the evidence still lands. PROVIDER reads are pinned
to `scripts/lib/vercel-cli.mjs` (`vercel@68.9.0`) and accept both `vercel billing usage` and the
pre-68 `vercel usage`: CLI 68 moved the subcommand, and the unpinned `@latest` read failed every
hour from 2026-12-10T15:46Z while spend climbed from about $17 to $25 a day. `scripts/vercel-log-errors.mjs` polls `vercel logs` (no log
drain, no paid ingestion), clusters by signature, and files new or rising signatures and route
spikes. `workers/prod-liveness` probes jov.ie and summer.jov.ie every minute from Cloudflare.
Vercel's own budget webhook (`POST /summer/v1/events/vercel` on Summer) is the event-driven path.

Hardening after the November pauses (2026-12-06):

- Spend Guard reads spend and budget live each run with the existing token fallback and never
  passes `--apply`. A missing billing read fails the job. The period end comes from
  `cycleStartDay`. The hourly output shows prior closed Pacific day charges, projected
  cycle-end spend, and when the trailing seven-day pace would cross the advisory $100 target.
- The guard compares the live team budget against `vercel-team-usage.cap.amountUsd` in
  `ops/registry/spend.json` and reports both values through the existing deduplicated
  remediation. The registry snapshot and historical period dates are reference data.
  A PR that changes a budget entry records the live value and the date it was read.
  The credentials spend check derives the active `billing-cycle` period from
  `cycleStartDay` (same as Spend Guard) and does not re-fire cap remediation for a
  closed cycle snapshot. A snapshot without `periodKey` still belongs to the
  cycle of its `observedAt`; a missing key must not keep a prior-cycle dollar
  amount alive (JOV-18491). Billing-cycle snapshots record `periodKey`.
- Per-service rate-of-change alerts on the team's daily charges: a `resource-spike` (yesterday
  over 3x the prior 7-day mean, at least $0.50) and a `resource-creep` (last 7 days at least
  1.5x the 7 before and $1/day more). The November CDN rise climbed $3 to $13/day without ever
  tripling in a day; creep catches that shape.
- Pre-merge: `scripts/cost-hotpath-guard.mjs` (external-api-guard lane) fails a PR that adds a
  Blob `list()`/`head()`, a Blob `put()` without `cacheControlMaxAge`, an interval poll against
  our API, a `force-dynamic`/`revalidate = 0` page, or a workflow step aimed at https://jov.ie.
  Existing sites are grandfathered in `scripts/lib/cost-hotpath-guard.ratchet.json`, which only
  shrinks (`--write`; `--report` lists them for the paydown job). Hard invariants: no Vercel cron
  more often than every 30 minutes, total cron runs per day at or under the recorded ceiling, and
  `images.minimumCacheTTL` of at least one day.
- Production CDN request shrink-only ceiling (JOV-17080): tracked in
  `scripts/lib/prod-cdn-requests-baseline.json` (daily Pacific ceiling before the cut). This PR
  moves only the **post-promote production-controller public-profile alias gate** onto the exact
  immutable deployment URL; synthetic Playwright and other scheduled `jov.ie` canaries stay on the
  canonical host until a follow-up proves bypass + journey parity on `*.vercel.app`.

### Production-continuity policy

`production-continuity.yml` probes both `jov.ie` and `summer.jov.ie` outside
Vercel. An exact `x-vercel-error: DEPLOYMENT_PAUSED` is classified separately
from a runtime 5xx, an HTTP 402 quota failure, and an observer/network failure.
When any target is unhealthy, the workflow runs two independent paths before it
preserves a red result:

1. It sends the existing Production Slack webhook a bounded incident packet and
   requires Slack's HTTP 200 `ok` transport acknowledgement. This proves webhook
   acceptance only. It does not prove that Tim saw or acknowledged the alert.
   A successful transport receipt suppresses repeats for the same stable
   incident key for 30 minutes; absent a human acknowledgement channel, the
   workflow then sends another reminder. A failed delivery retries on the next
   observation, and a changed affected target or failure class creates a new key.
2. It writes one stable `provider-unavailable` receipt through the existing
   delivery state machine on Gem. That admits a deduplicated Summer/Symphony
   investigation task without giving the observer Vercel credentials.

Vercel's personal Spend Management notification channels remain the primary
pre-pause signal. A September 13, 2026 readback showed Tim's SMS, Push, Email,
and Web selections enabled, but message delivery and human acknowledgement were
not observable. The Spend Management webhook field was empty. Do not host a
future receiver on the same Vercel team whose projects the budget can pause.
The policy library includes a fail-closed spend-rate forecast that returns
`unknown` for stale, future, reset-cycle, or drifting snapshots. It has no live
production feed yet: the current external probe detects availability, not
remaining budget. Commissioning the pre-pause path requires a signed Vercel
spend webhook or an external usage reader, an independent destination, and an
acknowledged founder route. Until those are configured and exercised, forecast
coverage remains explicitly unproven.

Budget policy is founder-first:

- At 50%, notify and observe. No budget mutation.
- At 75%, notify Tim and begin spend-source diagnosis immediately. No budget
  mutation.
- At 100% or a proven production pause, notify Tim and contain the spend source.
  Tim handles the budget/resume action during the configured acknowledgement
  window.
- If Tim is unavailable, an agent may propose one staged increase only after
  fresh spend evidence, containment proof, an expired acknowledgement window,
  and explicit numeric values for aggregate emergency ceiling, maximum stage,
  and minimum headroom. There are no code defaults for money or the window.
- Never increase a cap while the spend source is uncontained or under attack.
  One incident key permits at most one in-flight stage. Vercel metering and
  enforcement can lag, so a configured budget is not a guaranteed maximum bill.
- Increasing the team budget does not resume projects. Resume each affected
  project individually, then probe every production endpoint twice and retain
  the provider, runtime, notification, and agent-ingress receipts separately.

Ship now: the read-only observer, exact failure classification, acknowledged
Slack transport, and existing agent ingress. Re-evaluate when an external,
signed Spend Management webhook receiver and a verified Tim acknowledgement
channel exist. Then replace best-effort pre-pause polling with the signed event
while retaining the external availability probe as a deadman.

Activation still requires proving which Tim-observed on-call destination owns
the existing Slack webhook, exercising one synthetic incident end to end, and
observing one scheduled heartbeat from outside Vercel. Source and CI evidence do
not establish any of those runtime receipts.

### Selected external destinations

The adopt-first implementation uses existing provider and repository surfaces.
The Sentry availability monitors in this section are live as of the October 2,
2026 readback. The spend feed, founder-member binding, and emergency envelope
remain uncommissioned. An intended configuration is not evidence that a still
pending path is live.

| Role                                     | Selected destination                                                                                      | Exact configuration                                                                                                                                                                                                                                                                                               | Current receipt                                                                                                                                                                               |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Independent availability observer        | Sentry organization `jovie`, project `jovie-web`                                                          | Create `Jovie production serving` for `https://jov.ie/api/health/build-info` and `Summer production serving` for `https://summer.jov.ie/runtime/v1/health`; check every five minutes, alert after two consecutive failures, and notify on recovery.                                                              | October 2, 2026 API readback: the monitors in [Production Sentry monitors](#production-sentry-monitors-october-2-2026) exist and are connected to email alerts. The September 13 readback returned zero monitors; that token could not read project detectors (`403`). |
| Signed spend feed                        | Existing Cloudflare Worker `jovie-observability-ingest`                                                   | Extend it with `POST /vercel/spend`; verify the raw request body against Vercel's `x-vercel-signature` HMAC-SHA1 signature; require the expected Vercel team ID; accept only 50%, 75%, 100%, and billing-cycle-end events; persist the stable incident key before dispatch.                                       | The checked-in KV namespace ID is a placeholder and no deployed Worker hostname was found. The receiver is not commissioned, and a hostname must not be invented before deployment.           |
| Founder notification and acknowledgement | Vercel native Web, Email, Push, and SMS to Tim; Sentry Email to Tim as the independent availability route | Keep Vercel native delivery as the primary pre-pause notification. Bind both Sentry uptime monitors to Tim's verified Sentry member only after an authorized token can resolve that member identity. Treat Summer to iMessage and Ovie activity as recovery-time projections, not as the independent outage path. | Vercel channel selections are enabled, but delivery and human acknowledgement are unverified. The Sentry member ID is unresolved. No machine-readable Tim acknowledgement channel exists yet. |
| Operational transport                    | Existing Production Slack webhook and Gem delivery-state-machine ingress                                  | Retain HTTP 200 body `ok` as Slack transport acceptance and the stable Gem event as agent ingress.                                                                                                                                                                                                                | Neither receipt proves Tim saw or acknowledged an incident. Do not use either as the founder acknowledgement gate.                                                                            |

### Production Sentry monitors (October 2, 2026)

One-time Sentry setup in organization `jovie`, region `https://us.sentry.io`,
project `jovie-web` (`4510479236792320`). Summer has no separate Sentry project.
These rows are a live API readback, not infrastructure-as-code in this
repository. jov.ie error-rate monitor `10520248` and homepage uptime monitor
`10520249` already existed and were left in place.

| Signal | Monitor | Alert | Readback |
| --- | --- | --- | --- |
| jov.ie production error rate | [10520248](https://jovie.sentry.io/monitors/10520248/) `level:error`, production, `count()` per hour. Critical above 30, warning above 15, resolves at or below 8. | [2854889](https://jovie.sentry.io/monitors/alerts/2854889/) emails issue owners, fallthrough Active Members. Last triggered 2026-10-02T16:17:30Z. | Enabled. |
| summer.jov.ie production error rate | [10520461](https://jovie.sentry.io/monitors/10520461/) same thresholds. Query `level:error (url:*summer.jov.ie* OR transaction:*summer.jov.ie* OR server_name:*summer.jov.ie*)`. Created 2026-10-02T23:02:36Z. | Same alert 2854889. | Enabled. A 14-day search before creation returned zero matching events. This watches Summer only after that runtime reports errors to `jovie-web` with those fields. |
| jov.ie homepage uptime | [10520249](https://jovie.sentry.io/monitors/10520249/) GET `https://jov.ie` every 300s, timeout 10000ms, downtime threshold 2, recovery 1, production. | [6106070](https://jovie.sentry.io/monitors/alerts/6106070/) "Production uptime: jov.ie and summer.jov.ie". Email to issue owners / Active Members. Frequency 30 minutes. Triggers on first seen, reappeared, regression, and resolved. Created 2026-10-02T23:02:27Z. `lastTriggered` was null. | Enabled. The same-day check query returned no recent checks. |
| jov.ie build-info uptime | [10327180](https://jovie.sentry.io/monitors/10327180/) GET `https://jov.ie/api/health/build-info` every 300s, timeout 5000ms, HTTP 200–299, owner Tim. | Alert 6106070. | `uptimeStatus` ok. 2026-10-02T23:02:41Z check HTTP 200. |
| summer.jov.ie health uptime | [10327184](https://jovie.sentry.io/monitors/10327184/) GET `https://summer.jov.ie/runtime/v1/health` every 300s, timeout 5000ms, HTTP 200–299, owner Tim. | Alert 6106070. | `uptimeStatus` ok. 2026-10-02T23:01:52Z check HTTP 200 in 280ms. |

Uptime checks are external HTTP probes. They do not prove that Summer process
exceptions reach Sentry. Alert 6106070 is the notification path that was missing
when these uptime detectors had empty `workflowIds`.

The proposed emergency envelope remains inactive: aggregate ceiling `$15`,
maximum one-time stage `$2`, minimum remaining headroom `$1`, and a 15-minute
founder acknowledgement window. Activating those values, changing the Vercel
budget, resuming a project, binding these alerts to Tim's Sentry member,
deploying the Cloudflare spend receiver, or setting its secrets are separate
operational mutations and require their applicable approval and identity receipts.

#### Triage Sentry issue alerts

A `New Issue` alert reports a Sentry issue group. Confirm any hourly error-rate
breach separately in the corresponding production monitor, using the hour that
contains the event timestamp.

1. Open the event URL from the alert. Use the event to confirm the project,
   environment, release, and affected route, then inspect the exception and
   stack trace. If intake reports an unknown project, leave attribution open
   until the event identifies it.
2. Check the issue group's event count and recurrence around that timestamp.
   Compare the production monitor's count with its configured threshold for
   the same hour.
3. Record the event link, confirmed scope, and monitor result in the intake
   issue. If event access is unavailable, record that gap and leave root cause
   and production impact unverified.

---

## Layer 1: Provider Spend Caps (Checklist)

This is the primary defense. Walk this checklist on initial setup and re-verify quarterly as baseline traffic grows.

### Vercel

- Dashboard: **Settings → Billing → Spend Management**
- Action: enable hard cap (pauses project at limit; does NOT just alert)
- Set from an approved aggregate risk envelope and verified provider semantics;
  do not infer a safe cap from a blanket baseline multiple.
- Requires: Vercel Pro plan (Hobby has no spend management)
- Verify: take a screenshot of the configured cap and attach to the verification PR
- Verify every production project is individually live after a budget incident;
  a READY deployment does not override a project-level pause.

#### On-demand build concurrency for `jovie` (hard-capped)

**EVENT:** 2026-10-20, authorized by Tim. Vercel on-demand concurrency for
`jovie` prod/staging, Standard machine, hard cap $10/mo (cutoff at $8).

- Why: the `jovie` team has one concurrent build slot. On 2026-10-20 two
  staging generations queued 30+ min behind log-your-body `backup/**`
  previews and production stalled for hours.
- Machine: the `jovie` project is pinned to `buildMachineSelection: fixed`,
  `buildMachineType: standard` (4 vCPU). Elastic or Turbo would multiply the
  cost per build (Turbo is 30 vCPU).
- Price: each build is billed whole minutes × 4 vCPU × $0.0035. A prebuilt
  `jovie` deploy builds in under a minute, so it costs $0.014. The measured
  14 builds/day comes to about $6/month.
- Hard stop: Vercel Spend Management cannot cap one feature. Its only hard
  action pauses production for every project on the team, which is not
  acceptable. Instead, `.github/scripts/vercel-on-demand-ledger.mjs` runs
  before every staging and production deploy and is the only writer of the
  project's `elasticConcurrencyEnabled` flag. It reads `jovie` builds since the
  later of the billing-period start and enablement, and Vercel's billed build
  charges (`/v1/billing/charges`). Spend counts as the larger of the two.
  If the token cannot read billing, the per-build estimate alone is used.
  The ledger turns on-demand off when actual or projected spend reaches $8,
  warns at $5, and turns it off when spend is unknown or the machine is not
  pinned Standard. Turning it off only puts staging and production back on
  the normal queue. The policy lives in `.github/vercel-on-demand-policy.json`.
  Set `enabled: false` there to turn the feature off.
- Scope: on-demand is a project-level setting with no per-deployment switch.
  The `jovie` project has Git deployments disabled. Its builds are the
  staging and production CLI deploys, plus rare registry-admitted bounded
  previews, which the ledger also counts.
- Backstop: the team-wide Spend Management notifications (50/75/100%) in
  Layer 0 remain in place.

### Anthropic

- Dashboard: **Console → Plans & Billing → Usage limits**
- Action: set both **daily** and **monthly** caps
- Recommended daily: 2x typical day's spend (gives runaway ~12 hours before hard stop)
- Critical because we have 3 LLM-calling crons (`generate-insights`, `summarize-interviews`, `generate-playlist`) with no per-call ledger

### OpenAI (if used)

- Dashboard: **Billing → Usage limits**
- Action: set both **soft** (email alert) and **hard** (refuses requests) limits
- Recommended hard limit: 3x typical monthly spend

### Resend

- Dashboard: **Settings → API rate limit**
- Action: cap requests/hour at 10x typical send volume
- Critical because `frequent` cron's `sendNotifications` sub-job can fan out to many fans on release-day events

### Twilio (if used)

- Dashboard: **Console → Usage triggers**
- Action: set daily SMS spend cap with notification + suspend action

### Neon

- Already configured: compute autosuspend
- Verify: autosuspend timeout = 5 minutes (Neon dashboard → branch settings)

### Upstash Redis

- Approved pre-revenue ceiling: **$5/month** for `Jovie-1` pay-as-you-go.
  This is a hard maximum, not a target. Automated budget increases are disabled
  while the verified active paid-subscriber count is zero. Upstash account
  currently lacks a payment method, so the approved plan change remains
  unapplied until billing setup is completed.
- Hard tier limit: record the current monthly command quota in the production
  operations dashboard; the free-tier reference value is 500,000 commands.
- Provisioning status: the application emits the metrics and stable failure
  classes below. Production operations owns the Sentry dashboard and alert
  rules; do not claim continuous protection until those rules have been created
  and a synthetic event has reached the on-call destination.
- Quota early signal: configure alerts on the monthly sum of
  `redis.rate_limit_command_estimate` at 80% (warning) and 95% (critical).
  The metric uses the documented per-decision upper bound and a bounded limiter
  prefix; multiply writes by the database's current Global replica count.
- Anonymous anomaly signal: chart `anonymous.bot_detected` by its bounded
  `surface`, `reason`, and `blocked` dimensions. Warn when a 15-minute count is
  at least 100 and exceeds the same hour's four-week baseline by 5x; page at
  1,000 in 15 minutes. Production operations owns triage: correlate the surface
  with Vercel route volume, confirm that filtering happens before Redis, and
  tighten only bot rules that preserve anti-cloaking and paid-resource safety.
- Failure signal: configure paging for
  `redis.rate_limit_failure{failure_kind=quota_exceeded}` and the hourly
  `redis_operability_*` canary event.
- Mitigation: high-volume anonymous telemetry uses fixed windows with provider
  analytics off; documented payment-abuse exceptions retain sliding windows
  with analytics off. Known crawlers skip durable telemetry limiters, and quota
  errors open the shared Redis circuit for 15 minutes to stop retry
  amplification. Authentication routing state and native exchange codes are
  Postgres-backed, so Redis mitigation degrades analytics/rate-limit precision
  instead of blocking login.
- Recovery: restore write operability (quota reset, approved plan change, or
  replacement datastore), run the authenticated `/api/health/redis` write/read
  probe, then complete the production auth dogfood path before closing incident.
  Automation may apply the approved pay-as-you-go plan and hard cap, but must
  never delete/recreate the database, restore a backup, or rotate credentials.

### R2 / Cloudflare

- R2 has no native spend cap as of writing; rely on Layer 2 and bandwidth alerts in Cloudflare dashboard

---

## Layer 2: Cost Anomaly Gate Workflow

`.github/workflows/cost-anomaly-gate.yml` is configured for a 15-minute hosted
schedule plus manual dispatch. It queries Sentry for error event volume over
the last hour and compares against a 4-week same-hour-of-week baseline. On an
anomaly it leaves an Actions receipt and sends a Slack alert, and it alerts
again on each run until the volume drops. It has no Vercel
credentials and never mutates production. Confirmed release regressions are
rolled back only by the serialized production controller.

### What the count covers

The gate counts Sentry **error events** (`events-timeseries` with
`dataset=errors`). Sentry retired the earlier `events-stats` query with HTTP 410
in December 2026. On the last successful run before that, the old query
returned 125, 11, 23 and 242 events for windows where the errors dataset returns
125, 11, 23 and 251, so the thresholds and baseline carry over unchanged.

A runaway that **fails** (retry storm, cron erroring in a loop, provider limit
reached) shows up here.

A runaway whose every call **succeeds** is caught by a second count: sampled
production requests (`dataset=spans`, `is_transaction:true`, without
extrapolation, so about 1 in 10 real requests), read by
`scripts/request-volume.mjs` in the workflow's `request-volume` job. Its limits
are `LIMITS` in that script, and its alert names the top three routes.

- More than `10000` sampled requests in an hour, about 100,000 real ones. The
  busiest hour in the four weeks to 2026-12-27 was 7,516.
- More than `8` times the usual count for that hour, and more than `2000`.

Changing the trace sample rate moves these counts, so change the limits with it.
Requests that create no trace, and one long request that makes many paid calls,
are still invisible here. Layer 1 provider caps catch those.

An unreadable, partial or malformed Sentry response fails the run. It is never
counted as zero.

### Tunable knobs (workflow inputs on `workflow_dispatch`)

| Input | Default | Purpose |
|---|---|---|
| `threshold_multiplier` | `5` | Anomaly when current > baseline × this. |
| `absolute_floor` | `1000` | Independent anomaly threshold that catches high volume even when the baseline is elevated or unavailable. |
| `lookback_minutes` | `60` | How much recent traffic to evaluate. |

The multiplier and absolute floor are independent: crossing either threshold
sends the alert. This preserves the standing 5×-baseline alert even during
lower-traffic hours.

### Calibration procedure (run on initial setup)

1. **Watch Slack for 1-2 weeks.**
2. **Investigate every alert.** Was it a real anomaly or a false positive?
   - **Real anomaly with a known cause** (release-day notification fan-out, traffic spike from press): adjust `threshold_multiplier` upward or document as expected.
   - **False positive** (stable traffic, just baseline drift): adjust `threshold_multiplier` upward.
3. **Tune thresholds only from observed data.** This observer remains alert-only at every threshold.

### When the gate fires (on-call runbook)

A Slack alert lands with a link to the Actions run. Production is unchanged.

1. **Confirm production health and current deployment:**
   ```bash
   doppler run -- vercel ls --token "$VERCEL_TOKEN" | head -5
   curl -s https://jov.ie/api/health
   # 200 {"status":"ok"} when the database answers. 503 is {"healthy":false,"timestamp"} with no database field.
   ```

2. **Identify the deployment or traffic source correlated with the spike:**
   ```bash
   gh pr list --state merged --base main --limit 10
   git log --oneline <prior-prod-sha>..<rolled-back-sha>
   ```

3. **Find the runaway code path.** In order of speed:
   - **Sentry → Performance → Transactions** filtered to the spike window. Sort by count desc. The top-1 transaction is your culprit.
   - **Vercel → Logs** filtered to the spike window. Look for repeated patterns.
   - **Vercel → Functions** filtered to the spike window. Look for one function with 10-100x normal invocation count.
   - **Anthropic / Resend dashboards** for spend spike correlated to the same window.

4. **Verify Layer 1 caps held.** Spot-check Vercel Spend Management, Anthropic usage, Resend logs. If any provider went above its cap, the cap is misconfigured.

5. **Fix and redeploy through the serialized production controller.** Use its centralized rollback only when a release gate has structured confirmed-regression evidence.

6. **If false positive:** tune `threshold_multiplier` upward in `.github/workflows/cost-anomaly-gate.yml` and document why in the commit message.

---

## Layer 3: Credentials and Spend Registry

Summer was down from 2026-10-18 to 2026-10-20 because a time-boxed provider
grant (`SUMMER_GATEWAY_RECOVERY_GRANT`) expired and nothing watched it. Spend
and credit were spread across providers with no single view. The registry is
that single view. It holds metadata only: names, owners, consumers, scopes and
dates. It never holds a secret value.

| File | Holds |
| --- | --- |
| `ops/registry/credentials.json` | Each credential (owner, consumers, scope, name patterns, created/expiry, rotation, blast radius) |
| `jovie-private/ops/registry/third-party-grants.jsonl` (private `JovieInc/Ops` repo, read via `JOVIE_PRIVATE_DIR`; absent or empty fails the check loudly: a failed `read-private-third-party-grants` stage and a high `private-data:third-party-grants-unavailable` finding) | Grants third parties hold on Tim's and the org's accounts: Google linked apps (tim@jov.ie), GitHub OAuth and GitHub App user authorizations, JovieInc app installations. Each has scope, purpose, owner, last use and a revoke URL. The check lists stale, never-used or unexplained grants for review and never revokes anything |
| `ops/registry/inventory.gen.json` | Generated name inventory of every Doppler config, Vercel project, GitHub Actions store and the GitHub App installation list |
| `ops/registry/spend.json` | Each spend line (balance or spend snapshot, burn per day, cap and period, dated credits, read path) |

`scripts/credentials-spend-check.mjs` evaluates both files. It alerts:

- at 7 days (High) and 1 day (Urgent) before any dated credential, grant or
  credit, and every day after an active one expires;
- when runway drops under 14 days (Urgent under 7), or spend crosses 50%, 80%
  or 100% of a cap (one fingerprint per period and threshold; a line can set
  its own `cap.alertPercents`, as the Summer trial sub-caps do with 80/100);
- when a credential has no owner or no consumer, a secret-like name in a store
  belongs to no registered credential, or a workflow reads a secret the store
  does not hold.

Live reads, when their token is present: AI Gateway credits
(`AI_GATEWAY_API_KEY` or `VERCEL_OIDC_TOKEN`; burn is the `total_used` slope
from the committed snapshot), every Summer `*_GRANT` declaration's expiry on
Vercel (a new grant is watched from the first run after it is declared), and
Gem's Codex ledger (banked-reset redemption deadlines), and Summer's
provider-trial ledger (`summer-company/provider-trial/ledger.json`, the current
month's `bookedMicroUsd` per channel against the Workers AI $50 and Anthropic
API $30 sub-caps; set `SUMMER_PROVIDER_TRIAL_LEDGER` to a file or https URL,
with optional bearer `SUMMER_PROVIDER_TRIAL_LEDGER_TOKEN`). Every run records stage
timestamps (`jovie.credentials-spend-run/v1`).

Routing: the daily Remediation Sweep runs `--mode credentials` and files one
fingerprinted Linear issue per alert through the existing remediation intake,
which Summer's triage picks up. The run record is uploaded as the
`credentials-spend-run` artifact. On a host with more access (Gem), run
`node scripts/credentials-spend-check.mjs --live --receipt <jsonl> --file-linear`.

Refresh the name inventory with
`node scripts/credentials-inventory-collect.mjs --write` (needs `doppler`, `gh`
and a Vercel login; reads names only). Stores not refreshed for 8 days are
reported as stale.

When you add, rotate or retire a credential, or a provider changes a cap,
update the registry entry in the same PR.

---

## Verification of This System

### Initial setup (one-time)

- [ ] Layer 1: walk the checklist above. Screenshot every cap. Attach to the setup PR.
- [ ] Upstash: create and verify the 80%/95% command alerts, anonymous bot-volume
      warning/page rules, and quota-failure canary page before marking Redis
      anomaly protection active.
- [ ] Layer 2: confirm `cost-anomaly-gate.yml` is enabled and its 15-minute schedule is declared before treating it as continuous protection.
- [ ] Layer 2: trigger a synthetic observer run manually and confirm one issue + Slack message arrives:
  ```bash
  gh workflow run cost-anomaly-gate.yml -f threshold_multiplier=0 -f absolute_floor=0
  ```
- [ ] Layer 2: confirm the `Production – jovie` environment exposes `SENTRY_AUTH_TOKEN`. The workflow resolves canonical project `jovie/jovie-web` to a numeric Sentry project ID; it does not depend on repo-level org/project secrets or Vercel credentials.

### Ongoing (quarterly)

- [ ] Re-walk Layer 1 checklist. Increase caps as baseline traffic grows.
- [ ] Review last quarter's gate fires. Tune thresholds if false-positive rate > 1/month.
- [ ] Confirm repeated anomaly observations reuse the open incident without duplicate Slack alerts.
