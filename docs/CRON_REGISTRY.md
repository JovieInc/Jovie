# Cron Job Registry

> Symphony is the shipping lanes harness (`scripts/lanes/README.md`). The Symphony Elixir control plane is retired from Jovie; paths written `symphony-control/...` live in the private repo JovieInc/symphony-control (full history).

> **Question this answers:** "What scheduled jobs already run? Can I add my logic to an existing one?"
>
> **Canonical registry (2026-10-20):** every company automation (GitHub, Vercel, lanes, Gem, Macs, Codex, Summer, Managed Agents) is registered with owner, trigger, metric, run-receipt location, max staleness and kill switch in [`canon/automation-registry.jsonl`](../canon/automation-registry.jsonl) (one automation per line). CI (`automation-registry` source guard) fails when a GitHub cron, Vercel cron or lanes clock has no live entry, or a live entry outlives its schedule. `.github/workflows/automation-liveness.yml` is the dead-man: after each Runner Health Monitor run it compares every hosted-readable receipt to its max staleness (a missing or unreadable heartbeat is red) and files one fingerprinted Linear issue per silent critical loop. This page explains the jobs; the registry is the inventory.
>
> Before creating a new cron job, read [AGENTS.md — Infrastructure & Scheduling Guardrails](../AGENTS.md#infrastructure--scheduling-guardrails-critical).
> **JOV-5852:** execution follows information, not time. A GitHub Actions cron must declare `# clock-class:` (`skip-if-unchanged` | `production-liveness` | `temporal-resource` | `upstream-advisory`). Do not add a clock when a causal event already exists.
> **JOV-INV-042 (2026-10-11):** GitHub cron is frozen. `scripts/lib/ci-schedule-inventory.mjs` keeps `CRON_KEEP_REASONS` (since 2026-10-12 every kept clock names its time-bound external fact, calendar window, real resource limit, or owner-tracked replacement), `ADMISSION_CRON_DEBT`, and `POLLING_DEBT`; each list only shrinks. Admission and landing are event-driven or run from the Gem lanes tick; no workflow polls GitHub state.

## Shared scheduler rule (2026-10-31)

One scheduler per platform ([`canon/schedulers.json`](../canon/schedulers.json)): Vercel `frequent`, Gem lanes tick, GitHub Production Continuity Guard (follow it with `workflow_run`), Summer heartbeat; Mac and Cloudflare are planned. A new timer-driven entry in `canon/automation-registry.jsonl` must set `clock.scheduler` to its platform's scheduler and `clock.whyNotEvent` to why no event (webhook, queue insert, deploy hook, relay connect) can do the job; `validateScheduling` fails CI otherwise. Pre-existing timers are `grandfathered` and that list only shrinks. Inventory with runs per day: `node scripts/automation-schedule-inventory.mjs`.

## Codex Workspace Automations

Codex automations are heartbeats that wake one live goal thread; Codex is on-demand and is not a scheduler. The active ones are registered as `codex:*` in the registry with a migrate note (pause when the goal closes). The 2026-10-20 sweep archived 16 paused heartbeats to `~/.local/state/retired-loops/2026-10-20/codex-automations/` on the ops Mac. The `pr-comment-hardening-retro` and `weekly-agent-readiness` automations this page used to list were not installed there; their scripts (`scripts/pr-comment-retro.mjs`, `scripts/weekly-agent-readiness.mjs`) run on demand. Recurring needs go to the lanes tick, not a new Codex heartbeat.

## GitHub Actions Schedule

Scheduled workflows in `.github/workflows/`. Not Vercel crons — these run on GitHub-hosted runners.

> **Delivery (measured 2026-10-10..12):** GitHub delivered every sub-daily cron in this repository only about every 6 h (median gap 311-452 min). Workflows whose purpose depends on cadence (Production Continuity 5 min, Runner Heartbeat and Runner Health Monitor 10 min, Cost Anomaly Gate 15 min, Sentry Autofix Recurrence 1 h) are fired by the Gem lanes tick via `repository_dispatch` (`scripts/lanes/continuity_clock.py`); their cron stays as the backstop when Gem is down.

| Workflow | Schedule | Purpose | Source |
|----------|----------|---------|--------|
| `CI Duration Ratchet` | `25 6 * * *` UTC + push to local-gate files on `main` | Measures rolling p95 of recent PR merge-gate CI runs and fails + Slack-alerts when p95 exceeds the committed baseline + margin. `dev-loop` job times every `.husky/pre-commit` rung + pre-push publication against budgets in `scripts/dev-loop-latency.mjs`. | `.github/workflows/ci-duration-ratchet.yml` |
| `Shipping SLO Ratchet` | `13 7 * * *` UTC + manual | JOV-6783: rolling 7d p50/p95 across CI wall time (per required workflow event), merge-queue wait/ejection, PR lead time by lane, red→green remediation, production lag, and merges/day throughput vs the +8% WoW growth line and its second-order trend. >10% improvement held 3 days → draft ratchet PR on `docs/metrics/shipping-slo-baseline.json`; >20% regression/throughput drop or flat growth → exactly one ranked `slo-regression` Linear issue (required `## Win`; sticky while open; re-rank after verified/not-reproduced). Commits `docs/metrics/shipping-slo-latest.json` so the Symphony lanes status gist (`scripts/lanes/doctor.py`) embeds the `slo` block. The snapshot also carries a `freshness` block (24h cadence, stale after 30h, the gap since the snapshot it replaced, and the per-source collection status) so a cancelled run shows up as a stale snapshot instead of reading as fresh data. The same run derives `jovie-stage-event/v1` stage timings (24h/7d/28d p50/p95/n + regression flags) into `docs/metrics/stage-timings-latest.json` ([STAGE_EVENTS.md](metrics/STAGE_EVENTS.md)). LLM-free. | `.github/workflows/shipping-slo.yml` |
| `Merge Queue Ruleset Verify` | `17 6 * * *` UTC + push to ruleset/source files on `main` + manual | Live GitHub ruleset 10512119 parity (`pnpm ci:merge-queue:verify`). Also runs on `main` pushes to ruleset/source files. Slack on failure. Not a source-PR or merge-group gate. | `.github/workflows/merge-queue-ruleset-verify.yml` |
| `Vercel Preview Cleanup` | (see workflow) | Terminal-event cleanup: cancels/deletes preview deployments for a closed PR's ref and emits a `jovie-preview-env-cleanup/v1` receipt (JOV-5941). | `.github/workflows/vercel-preview-cleanup.yml` |
| `M2 Revenue-Path Canary` | `37 6 * * *` UTC + Production Controller `workflow_run` + manual / `workflow_call` | Daily + deploy-hook money-path probe: signed-out → claim → $199 Pro checkout → activation. Timestamped receipt; Slack + Linear with repro on red. Distinct from Canary Health Gate uptime. | `.github/workflows/m2-revenue-path-canary.yml` |
| `Golden Path Nightly` | `23 9 * * *` UTC (skip-if-unchanged) + manual | JOV-6920: dispatches the real-auth + Stripe test-mode Golden Path lane in `ci.yml` on `main` and exits (skipped when main has a green Golden Path under 24 h old). The dispatched run's `Golden Path Report` job files one fingerprinted P0 Linear issue on red or resolves it on green; a red run reopens the existing issue into Todo. Acquisition eligibility reads that ci.yml job, not this dispatcher. Its completion also starts the daily `claim-checkout-dogfood.yml` run ($12 claim browser dogfood, Stripe test mode, `workflow_run`), which also runs after every successful Staging Controller and files its own fingerprinted issue. | `.github/workflows/golden-path-nightly.yml` |
| `Security Scanning` | `0 14 * * 1` UTC (upstream-advisory) + push to `main` + manual | JOV-7565: weekly dependency/SAST baseline — upstream OSV/Semgrep advisories publish on their own clock, so push-only triggers can miss new findings on unchanged source. Uploads SARIF with read-contents/security-events only. | `.github/workflows/security.yml`, `scripts/security/` |
| `VOC Mine` | `0 14 * * 1` UTC (upstream-advisory) + manual | JOV-7701: weekly mining of public complaints and payment objections about the tools Jovie replaces (app reviews, review pages, HN). Uploads anonymized classified items as a 90-day artifact. Skips only when `VOC_TARGETS_JSON` is empty (`EXA_API_KEY` missing → Exa/Trustpilot empty, App Store+HN still run); on-demand runs publish dated receipts to gbrain `ops/voc/`. | `.github/workflows/voc-mine.yml`, `scripts/voc/README.md` |
| `Remediation Sweep` | `11 8 * * *` UTC daily; `17 8 * * 1` UTC weekly + manual `dry_run` | JOV-7552/JOV-7592: files or reopens fingerprinted Linear issues when a watched failure returns. Weekly: open-draft rollup. Daily: `lane-fix-exhausted` older than 24h on unheld PRs (held PRs belong to the hold nag), hold labels idle more than 7d, terminal-red non-draft `summer-config` PRs, Summer receipt staleness, Vercel production ERROR, and the credentials/spend registry (`--mode credentials`: expiry 7d/1d, runway under 14 days, 50/80/100% caps, unowned secrets; `docs/COST_MONITORING.md` Layer 3). GitHub reads are limited to Jovie and summer-config. The Vercel job skips with a warning when no read-only token secret is set. | `.github/workflows/remediation-sweep.yml` |
| `Production Synthetic Monitoring` | `17 */6 * * *` UTC for deep browser synthetics; `47 7 * * *` UTC for Web AI health; manual | Existing front-door/auth/profile coverage plus one daily production Gateway turn for web chat, insights, pitches, titles, and packaging. Web AI failures emit a redacted receipt, Slack alert, and high-priority Linear bug signal with the founder allowlist name. | `.github/workflows/synthetic-monitoring.yml` |
| `Summer Eve identity check` | `17 7 * * *` UTC (daily) + `workflow_dispatch` + every pull request | Rejects a Summer per-deployment URL or deployment-id pin in source. Scheduled and manual checks on main send one caller-tagged production request when the pause gate allows it and confirm `https://summer.jov.ie/runtime/v1/identity` is source-bound production project `prj_LaVQva346cjp5XfrbAIIQUln7tPH`. A Vercel readback runs only when `SUMMER_PIN_CHECK_VERCEL_TOKEN` is present. | `.github/workflows/summer-eve-pin.yml` |

## Changed-evidence workflows

Broad test and analysis suites are deliberately absent from the schedule table. `nightly-tests.yml`, `nightly-testing-agent.yml`, `e2e-full-matrix.yml`, `test-coverage-audit.yml`, `sonarcloud.yml`, and `codeql.yml` run on relevant `main` input changes; `test-flakiness-report.yml` runs after terminal test-workflow events. Each retains explicit manual dispatch. Fleet Gate Refresh runs on `main` pushes, main CI completion, signed Linear Triage `repository_dispatch`, and manual dispatch, writing the canonical receipt only as a stale fallback; the Gem lanes emitter (`scripts/lanes/fleet_gate_emitter.py`) keeps it fresh between events, so its former `*/5` cron and Runner Heartbeat's dispatch are gone. The disabled Main CI health monitor, Quarantine Recovery, and Auto-PR on Agent Push workflows were deleted on 2026-10-12 (git history has them). Actions Cache GC (which also prunes superseded main generations) runs on every `main` push, which is when large caches are saved. Design Governance (JOV-INV-026 performance pack included) and Visual & A11y Tests (the JOV-INV-018 whole-system Storybook axe sweep) run on the `main` push that changes their inputs. Repo-state audits run on the `main` push that changes their inputs: Doc Gardening Agent and Deprecation Intake (dependency/toolchain paths). Marketing Certification Producer evaluates everything since its last successful run, so a replaced or failed run needs no clock. Security Suppression Audit runs per bot review. Brand Scrub is enforced only in `ci.yml` (diff scan) and the ci-fast structural pytest lane. `ci-schedule-inventory` fails CI if any of these workflows regains a cron without being removed from the evidence-driven registry with a reviewed rationale.

The flakiness report compares completed jobs from exact attempts of the same
main CI run, retaining prior outcomes for steps omitted by partial reruns. A
main CI push completion can file a Linear issue for a failed test step that
recovered on that attempt. Issues dedupe by exact job and step; evidence
dedupes by run and recovery attempt. This does not identify an individual test,
rerun CI, or authorize quarantine or ledger changes.

## Learning delivery (JOV-8427)

Shipping SLO's daily clock measures shipping signals only. Its weekly
post-mortem learning step and artifact are retired. Quality Gap Finder retains
its `main` evidence pushes and `quality-gap-scan` deliveries; scheduled calls
to its handler and post-mortem review are rejected before scans or writes.

Growth intake v2 binds a causal event and source revisions rather than an ISO
week. Weekly v1 receipts remain historical and cannot admit analysis. Delivered
terminal/exception evidence, changed source evidence, confidence/value threshold
crossings, and relevant pending jobs cause bounded reconsideration. A week or
night passing does not. See [current ownership and acceptance](quality/EVENT_DRIVEN_LEARNING.md).
Hermes's nightly dispatch-log learning is superseded; the local history below
cannot authorize reactivation or a full-log sweep.

## Local Hermes Launchd Schedule

Retired with Hermes (2026-09-05); the registry records them as `retired` with archive paths. This table does not authorize installation or activation.

| Unit | Schedule | Purpose | Source |
|------|----------|---------|--------|
| `co.jovie.hermes.cron-pipeline-scoreboard` | retired | Hard-exits with `retired_linear_only` before reading or publishing historical GitHub-Issue funnel counts. The Linear-primary Gem HUD retains PR/Actions delivery reporting and fails closed when Linear backlog data is unavailable. | `symphony-control/jobs/pipeline-scoreboard.ts` |
| `co.jovie.hermes.cron-gbrain-health-summary` | 07:15 local daily | Verifies the Tailscale-bound HTTP health endpoint, source freshness, and that exactly one server is running; retains `gbrain doctor` as an advisory diagnostic, writes `ops/gbrain-health/latest`, and posts the summary to Telegram/Slack. | `symphony-control/jobs/gbrain-health-summary.ts` |
| `jovie.gbrain-compounding.health-claims` | After health summary (same host); `workflow_dispatch` verify only | Compounds the health digest into durable claim pages under `ops/gbrain-health/claims/*` with put+read-back; exits 0 with explicit `needs-probe` / `gbrain-unavailable` when the CLI is missing. No new GitHub cron (JOV-INV-042). | `scripts/gbrain-compounding/run.mjs` |

## Local Symphony Host Schedule

These machine-local units run from launchd on macOS and systemd user timers on Linux. They are
not GitHub or Vercel cron jobs.

| Unit | Schedule | Purpose | Source |
|------|----------|---------|--------|
| `com.jovie.lanes` / `jovie-lanes.timer` | Every 5 minutes + load/boot | Drain-safe release update, then dispatch idle provider seats. Event-driven workers pull again immediately; this is the idle fallback. | `scripts/lanes/install.sh`, `scripts/lanes/lane_runner.py` |
| `com.jovie.lanes-watchdog` / `jovie-lanes-watchdog.timer` | Every minute + load/boot | Local-only factory liveness observer. Performs at most three bounded recoveries through the installed lanes service, verifies a new admitting/writing observation, and alerts only on exhaustion or decision-required capacity loss. Installed on Gem 2026-10-20 (`jovie-lanes-watchdog.timer`, from the installer template); its receipt is `~/.local/state/jovie-lanes/factory-watchdog.json`, which the lanes doctor watches through the automation registry. | `scripts/lanes/install.sh`, `scripts/lanes/factory_watchdog.py` |

**Proposed, not active:** the market signal watcher (`scripts/signals/signal_watch.py`) is built to
run from the Gem lanes tick like `yc_corpus.tick`: at most one detached run every 6 h. It polls the
curated changelog list in `scripts/signals/sources.json` with conditional GETs, reads X bookmark
exports and new posts from the tracked X accounts (one Grok CLI call per run on Tim's SuperGrok
seat, `scripts/signals/x_grok.py`; internal use only, never a product path; X has no push trigger, so
this is a backstop poll whose publish-to-observed dwell is recorded as stage `market-signal:published`;
kill switch `SIGNALS_X_DISABLED=1`), classifies them with Jev under a $0.25/day cap, writes `signals/` gbrain pages, and sends
at most 3 cards a day to Summer's `market-intel` source. `scripts/lanes/**` has a sole writer, so
the hook (`signal_watch.tick(host.state)` in `finish_dispatch`, plus `scripts/signals` in
`RELEASE_EXTRAS`) is proposed to the lanes owner rather than edited here. The upstream changelogs
publish on their own clock (`upstream-advisory`); adding a GitHub cron would grow the frozen
JOV-INV-042 allowlist.

## Production Schedule

Source of truth: `apps/web/vercel.json`. The Vercel project's Root Directory is set to `apps/web/` (verified via `vercel project inspect jovie`), so Vercel reads that file, not the repo-root `vercel.json`. The root-level `vercel.json` exists for historical reasons and is **not** what Vercel consumes — keep both in sync until it can be deleted (see JOV-1901 / AUTOMATION_AUDIT.md for the original deletion intent).

| Cron Path | Schedule | Frequency |
|-----------|----------|-----------|
| `/api/cron/frequent` | `*/30 * * * *` | Every 30 minutes (cut 2026-10-29 from `*/15 * * * *`: zero-user cost cut) |
| `/api/cron/queue-tick` | `*/30 * * * *` | Every 30 minutes: shared fail-safe drain for interview, ingestion, workflow-run and merch queues. Enqueue sites kick individual queues at insert time; per-queue routes remain callable. A failing queue makes the tick return 500 and is reported to Sentry by name (`queue-tick:<queue>`). Replaces five direct schedules, including the voice-pipeline no-op, while preserving the zero-user polling cost cut. |
| `/api/cron/daily-maintenance` | `0 0 * * *` | Daily at midnight UTC |
| `/api/cron/generate-insights` | `0 5 * * *` | Daily at 05:00 UTC |
| `/api/cron/generate-playlist` | `0 6 * * *` | Daily at 06:00 UTC |
| `/api/cron/process-pre-saves` | `0 2 * * *` | Daily at 02:00 UTC |
| `/api/cron/monitor-metadata-submissions` | `0 * * * *` | Hourly |
| `/api/cron/process-metadata-submissions` | `0 4 * * *` | Daily at 04:00 UTC |
| `/api/cron/public-profile-canary` | `13 6 * * *` | Daily at 06:13 UTC |
| `/api/cron/auth-signup-onboarding-canary` | `23 6 * * *` | Daily at 06:23 UTC (JOV-1871) |
| `/api/cron/artist-daily-snapshots` | `15 9 * * *` | Daily at 09:15 UTC. No-op unless `ARTIST_DAILY_SNAPSHOTS` is true. YouTube Data API statistics when `YOUTUBE_DATA_API_KEY` is set; Wikimedia pageviews. Social HTML waits for isolated egress. |

`cleanup-sms-intents` was folded into `daily-maintenance` as a sub-job per JOV-1901 (see AUTOMATION_AUDIT.md). Other cron route files exist as standalone endpoints whose logic is called as sub-jobs of `frequent` or `daily-maintenance`. `apps/web/vercel.json` is the schedule source of truth.

**Auth:** All crons use `Authorization: Bearer ${CRON_SECRET}`. The `data-retention` route additionally uses timing-safe comparison + origin verification.

---

## Consolidated: `/api/cron/frequent`

**maxDuration:** 60s | Orchestrates sub-hourly jobs in a single cold start. Each sub-job has independent error handling.

| # | Sub-job | When It Runs | What It Does |
|---|---------|-------------|--------------|
| 1 | dbWarmPing | Every invocation | `SELECT 1` to keep Neon compute from auto-suspending |
| 2 | campaigns | Every invocation | `processCampaigns()` (drip sends) + `cleanupExpiredSuppressions()` |
| 3 | pixelRetry | `minute >= 30` | Retries pending pixel event forwarding to ad platforms (FB, Google, TikTok) |
| 4 | scheduleNotifications | Every invocation | Finds releases dropping in next 24h, creates `fanReleaseNotifications` rows |
| 5 | sendNotifications | Every invocation | Sends pending release-day fan notifications via email |
| 6 | leadDiscovery | Every invocation | SerpAPI lead discovery, qualification, auto-approve (gated on `leadPipelineSettings.enabled`) |
| 7 | outreach | Every invocation | Sends a batch of pending outreach emails after auto-approve |
| 8 | alphabetCache | `hour % 6 === 0 && minute < 15` | Warms Spotify alphabet cache |
| 9 | ingestionFallback | If elapsed < 50s | Claims/processes up to 2 ingestion jobs as fallback for dedicated cron |
| 10 | redisOperability | Hourly (`minute < 15`) | Runs a namespaced `SET` / `GETDEL` / `DEL` canary with a 60-second TTL; emits a stable Sentry failure class on quota exhaustion, mismatch, or unavailability |
| 11 | workflowApprovalRecovery | Every invocation | Recovers accepted suggested_actions missing workflow_runs enqueue |
| 12 | youtubeLibraryRefresh | Every invocation | JOV-5136: re-syncs YouTube channels stale >24h via `runScheduledRefreshes`. No-op (`provider: null`) until the OAuth connector lands with JOV-3189 |
| 13 | billingSyncRemediation | Every invocation | JOV-7558: reads the billing audit log and unprocessed Stripe rows. Files one Linear issue labeled `remediation:billing-sync-stale` or `remediation:billing-webhooks-stuck` when the last reconciliation heartbeat is older than 48 hours or a webhook is stuck. Does not call `/api/billing/health`. |
| 14 | canaryReceiptFreshness | Hourly (`minute < 15`) | Reads the two daily acquisition-canary reports; missing, invalid, future or 26-hour-old receipts fail the sub-job with Sentry `canary_receipt_stale`, even when acquisition is disabled. Two Redis reads/run; no new schedule (JOV-7895). |
| 15 | summerCardDefaults | Every invocation | Default-plus-deadline contract: records each overdue pending Summer card's declared default (`approve`/`reject`; `reject` when none was declared) with `decidedBy: default-on-expiry`, so no founder ask waits forever. One KV list read, at most 100 compare-and-set writes; a concurrent founder decision wins. |
| 16 | proofStats | Hourly (`minute < 15`) | Measures the production proof stats (`apps/web/data/proof-stats/registry.json`, source kind `production`) with internal/test/synthetic accounts excluded, publishes a `proof-stats/observations` content-record version when a value or a publishable state changed, and records milestone, published and withdrawn events for Summer. Four counts and at most one version write per run; no new schedule. |
| 17 | companyHistory | Hourly (`minute < 15`) | Fills `summer:company-history:v1:*`: merged-PR counts per Pacific day for the org and the Jovie, LogYourBody and summer-config repositories, 120 days kept. Today and yesterday every run; older days only until final (observed an hour after they ended). At most two aliased GitHub search requests per run; Beside it, `summer:company-history:v1:daily:*` holds signups, paid signups and onboarding chats (one grouped first-party query each), AI Gateway spend in cents (one hourly report), failed CI runs on Jovie (one REST total_count per day, at most 14 per run) and Linear JOV issues opened and closed (one aliased request each), with the same today-and-yesterday plus not-yet-final rule. Summer's history, metrics and chart routes read the cache with zero provider calls. |
| 18 | founderWelcome | Every invocation | Files one `outbound` founder welcome card per admitted /start visitor with a claimed profile, and sends a welcome email only where that person's own card is approved and its recipient and words still match. Cards never default or expire into a send. One admitted-visitor query and one KV read per visitor; no new schedule. |
| 19 | testAccountCleanup | UTC hours 1, 7, 13, 19 (`minute < 30`) | Removes agent test accounts whose lease (`test_account_leases`, created only by `POST /api/internal/test-accounts`) has expired or was released, and closes those leases. Never touches an account without an open expired lease that predates it, a customer (`account_class` null), a subscriber or an account with founder-review uploads. Counts the older dogfood-tmp and prodcert-run families read only. One `[test-account-cleanup] run` log line per run; a failed run logs `[test-account-cleanup] failed` and opens or comments on one Linear `repair` issue. A few indexed queries per run; no new schedule. |
| 20 | shippedFixDeployStamp | Every invocation | JOV-12766 release event: `recordShippedFixDeploys()` sets each shipped fix's deploy time idempotently (`setIfAbsent`). Moved here from the production boot hook, where every cold-started function POSTed the stamp route and cold-started it in turn (8,623 stamp requests and equal database writes on 2026-12-09). Four idempotent writes per run; no new schedule. |
| 21 | storedSizeChecks | Every invocation | Reads the stored size of account videos uploaded since their upload URL was issued, deletes any over the upload limit, and drops each check once its URL has expired. One Redis read and at most 200 storage reads per run; no new schedule. Logs one `upload-cleanup:` line with counts. |
| 22 | teleprompterUploadIntents | Every invocation | Removes teleprompter take uploads whose links expired before the take was saved, then releases their quota. At most 50 per run; daily maintenance runs the same cleanup as a backstop. No new schedule. Logs one `upload-cleanup:` line with counts. |
| 23 | claimProofReminder | Every invocation | Reminds the reviewer in Slack once per proof an artist sends, from 18 hours after it was sent, so the 24-hour review promise can be kept. Decides nothing. One profile query; a reminder that did not go out fails the job and is tried again on the next run. |
| 24 | customerVoiceHandoff | Every invocation, Summer call only when 45s of the shared 60s budget remains | Retries one saved customer message Summer has not accepted. Same id, at most 3 resends, only when the 45s call stays inside the Pacific day of the first try, and never a row saved before the `handoffEligible` marker. Then one Sentry report of id, channel, urgency, reason, attempt count and first-try time. No email. No new schedule. |

Source: `apps/web/app/api/cron/frequent/route.ts`

## Consolidated: `/api/cron/daily-maintenance`

**maxDuration:** 300s | Runs once daily at midnight UTC.

| # | Sub-job | When It Runs | What It Does |
|---|---------|-------------|--------------|
| 1 | cleanupPhotos | Every day | Deletes orphaned `profilePhotos` (failed uploads >1-24h) + Vercel Blobs |
| 2 | cleanupKeys | Every day | Deletes expired `dashboardIdempotencyKeys` |
| 3 | billingReconciliation | Every day | Reconciles DB subscription status with Stripe, replays stored unprocessed webhooks without Stripe writes, and records a `reconciliation_run` heartbeat |
| 4 | cleanupSmsIntents | Every day | Marks expired SMS subscribe intents, hard-deletes rows >24h old (folded from standalone cron per JOV-1901) |
| 5 | waitlistAutoAccept | Every day | Auto-accepts bounded waitlist capacity when the admin setting enables it |
| 6 | profileSearchMonitoring | Every day | Runs profile-search monitoring inside a bounded 90-second sub-budget |
| 7 | discographyReEnrich | Every day | Sweeps a bounded batch of under-enriched discographies |
| 8 | onboardingScriptAggregation | Every day | Recomputes onboarding conversion counters, mines lint-clean candidates, and promotes or retires variants |
| 9 | aiCrawlerAnalytics | Every day | Syncs Cloudflare zone AI-crawl analytics into `ai_crawler_analytics_snapshots` per artist profile when configured |
| 10 | releaseOutcomeReconciliation | Every day | Reconciles bounded release-workflow outcome snapshots and fails visibly on partial errors |
| 11 | founderReviewUploadLeases | Every day | Deletes expired private founder-review uploads that never bound to a receipt; quarantines and reports cleanup failures |
| 11c | legacyClaimSweep | Every day, only with `FEATURE_CLAIM_LEGACY_PROOF_SWEEP=true` | Grandfathered (legacy) claims: stamps the 30-day nudge stage once, then reopens 50k+ claims past the window as proof-only requests (page private) with a review card. Bounded to 200 rows per run; idempotent |
| 12 | dataRetention | **Sundays only** | Heavy: purges old analytics, click events, audience members, pixel events, webhook events, audit logs, chat messages, ingestion jobs per retention policy |

> **Note:** `scheduleNotifications` was previously listed here but has been called directly from `/api/cron/frequent` for sub-hourly scheduling. It is NOT a daily-maintenance sub-job. See AUTOMATION_AUDIT.md for rationale.

Source: `apps/web/app/api/cron/daily-maintenance/route.ts`

## Standalone Cron Routes

These have their own Vercel schedule OR exist as callable endpoints (also invoked as sub-jobs above):

| Route | maxDuration | Description | Also called by |
|-------|-------------|-------------|----------------|
| `/api/cron/generate-insights` | 300s | AI insights for eligible Pro/Founding/Growth profiles with sufficient click data | — |
| `/api/cron/purge-pixel-ips` | 60s | NULLs `client_ip` from pixel events >48h old (privacy); retains `ip_hash` (not scheduled directly; file kept as admin escape hatch) | `daily-maintenance` |
| `/api/cron/generate-playlist` | 300s (default) | Daily AI playlist generation for admin review | — |
| `/api/cron/process-pre-saves` | 300s (default) | Processes pending Spotify pre-saves where release date has passed; up to 500/run | — |
| `/api/cron/cleanup-sms-intents` | 60s | Marks expired SMS subscribe intents and hard-deletes rows >24h old (no longer scheduled directly — called via `daily-maintenance` sub-job; file kept as admin escape hatch) | `daily-maintenance` |
| `/api/cron/monitor-metadata-submissions` | 60s | Polls third-party metadata pages for drift detection; read-only snapshot workflow | — |
| `/api/cron/process-metadata-submissions` | 60s | Sends queued metadata submissions; processes the outbound send queue | — |
| `/api/cron/billing-reconciliation` | 60s | Standalone entry for billing reconciliation | `daily-maintenance` |
| `/api/cron/cleanup-idempotency-keys` | 60s | Standalone entry for key cleanup | `daily-maintenance` |
| `/api/cron/cleanup-photos` | 60s | Standalone entry for photo cleanup | `daily-maintenance` |
| `/api/cron/data-retention` | 300s | Standalone entry with enhanced auth | `daily-maintenance` |
| `/api/cron/pixel-forwarding` | 60s | Forwards up to 500 pixel events to ad platforms | `frequent` |
| `/api/cron/process-campaigns` | 60s | Processes drip campaign sends | `frequent` |
| `/api/cron/sync-ai-crawler-analytics` | 120s | Standalone entry for AI crawler analytics sync | `daily-maintenance` |
| `/api/cron/schedule-release-notifications` | 60s | Schedules release-day notifications | `daily-maintenance` |
| `/api/cron/send-release-notifications` | 120s | Sends notifications; recovers stuck rows >10min; max 100/run | `frequent` |
| `/api/cron/public-profile-canary` | 30s | Lightweight HTTP health check: GET /authqaprod, /authqaprod/alerts, /authqaprod/listen, POST /api/audience/visit, plus the release-draft link check on /authqaprod (JOV-17922); emits Sentry breadcrumb + writes Redis key for admin ops panel (JOV-1872) | — |
| `/api/cron/auth-signup-onboarding-canary` | 30s | Lightweight HTTP golden-path check: GET /signup, /signin, /start, POST /api/chat onboarding probe; emits Sentry breadcrumb + writes Redis key for admin ops panel (JOV-1871) | — |
| `/api/cron/artist-daily-snapshots` | 300s | Append-only official-API snapshots for a capped batch of known artists. Default-off (`ARTIST_DAILY_SNAPSHOTS`). Social HTML is not fetched from core. Failures fingerprint as `remediation:artist-snapshots`. | — |
| `/api/cron/track-daily-snapshots` | 300s | Unscheduled, disabled by default. Requires explicit TRACK_DAILY_SNAPSHOTS=true and TRACK_DAILY_SNAPSHOT_USERNAMES; append-only per-song daily signals; idempotent per song, source and UTC day. Failures fingerprint as `remediation:track-snapshots`. | — |

## LLM Model Usage in Web App Crons

> **OpenRouter free-model swap status (JOV-1970):** OpenRouter is not yet integrated in `apps/web/`. The three LLM-calling crons currently use Anthropic models directly. Swap to `nvidia/llama-3.3-nemotron-super-49b-v1:free` is deferred to JOV-1970.

| Cron | File | SDK | Model |
|------|------|-----|-------|
| `generate-insights` | `lib/services/insights/insight-generator.ts` | Vercel AI SDK Gateway (`@ai-sdk/gateway`) | `anthropic/claude-haiku-4-5-20251001` (via `INSIGHT_MODEL` constant) |
| `summarize-interviews` | `lib/interviews/summarize.ts` | Anthropic SDK directly (`@anthropic-ai/sdk`) | `claude-haiku-4-5-20251001` (hard-coded) |
| `generate-playlist` | `lib/playlists/generate-concept.ts` + `curate-tracklist.ts` | Anthropic SDK directly (`@anthropic-ai/sdk`) | `claude-haiku-4-5-20251001` (concept) + `claude-sonnet-4-20250514` (tracklist, hard-coded) |

To swap these to OpenRouter free Nemotron, see JOV-1970 for the full integration checklist.

## Adding Logic to an Existing Cron

1. **Prefer adding a sub-job** to `frequent` (sub-hourly) or `daily-maintenance` (daily) rather than creating a new route
2. Add independent error handling so one sub-job failure doesn't block others
3. Use conditional execution if the logic doesn't need to run every invocation (see frequency patterns above)
4. Creating a new cron route requires explicit human approval — see AGENTS.md guardrails
