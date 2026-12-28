# GitHub Workflows

## Deployment Model

This repository uses trunk-based development with a single long-lived branch:

- **`main`** → releases to **jov.ie** only after exact queue provenance or the fail-closed direct-main fallback
- Source PRs run deterministic fast checks only (typecheck, lint, portable iOS contract, boundaries, policy, diff secret scan)
- GitHub's native `merge_group` head adds only path-selected Web unit/build, shared-contract integration, and model-free Promptfoo/golden evidence; path-selected iOS/Mac Fast Unit is deferred off the queue (hosted macOS pool) and recovered on queue-proven main via `ci-apple-post-queue`; full iOS simulator UI/screenshot regression gates TestFlight upload
- A hosted secretless route job uses the fixed unit pool only after a fresh successful Runner Heartbeat; stale, malformed, timed-out, or API-uncertain evidence selects `ubuntu-latest` before unit shards queue
- Heavy evidence runs only through hosted manual, scheduled, or repository events; no PR label fans out CI
- Every exact successful `main` CI attempt enters one fixed `production-mutation` FIFO; the controller revalidates the CI attempt and current SHA before staging or production mutation, with one bounded hosted recovery rerun. A completed-success controller plus exact successful `Production Verified` job makes a generation marker authoritative; one interrupted post-upload marker can consume one SHA-bound recovery lease before any repeated mutation.
- Post-deploy hosted public, homepage, and Lighthouse probes target the immutable deployment URL while the controller retains the lease through `Production Verified`. Staging first proves exact deployment-ID/full-SHA alias ownership, then staging and production exercise both real OAuth buttons and Better Auth catch-all requests; `/api/auth/ok` is namespace liveness, not runtime auth proof. Authenticated exact-build smoke uses the one allowlisted production identity and a fresh OTP read from Better Auth's protected verification store.
- Production jobs use explicit least privilege: only the dedicated no-checkout, no-secret `attest-staging-build` job receives OIDC/attestation writes; secret-bearing deploy jobs receive no OIDC/attestation permission. Every checkout disables persisted Git credentials, and Vercel tokens/runtime values stay in process environment rather than command arguments.

## Drain Activation Order

Workflow triggers below describe YAML capability, not live GitHub enablement.
The all-PR drain is retired: **Merge Queue Auto-Enroll** is disabled and removed at source,
while **Auto-Ready Agent Drafts** has been `disabled_manually` since
2026-07-20 (verified 2026-09-20) — drafts are undrafted by their writer, not
automatically; re-enabling it is a founder decision. Enable **Main CI Health
Monitor** only after
the queue and production topology have produced bounded proof. GitHub AI
Orchestrator, GitHub AI Dispatcher, Agent Tick, Agent Landing Sweep, and Stuck
Draft Auto-Close were deleted on 2026-10-12; Taste Classifier and Taste Label
Guard are deleted at source. Main Autofix and Auto-Fix Lint
on Agent Drafts are retired at source — the lanes fix loop owns PR and red-main
repair (Agent Pipeline was deleted on 2026-10-12). Keep PR
Conflict Handler, Auto-PR on Agent Push, and the legacy Release Loop disabled
throughout the drain. The newly added Production
Controller, Production Controller Health, and Production Release workflows
should register active on land; verify their live state before relying on
continuous delivery. A workflow-file merge does not re-enable a workflow that
GitHub already marks disabled. GitHub AI Orchestrator workflow ID `306926687`
was verified `disabled_manually` at rollout preparation. Runner Health Monitor
workflow ID `307794302` was re-enabled after its observer-only definition
landed and is `active` (verified 2026-09-20); it remains observer-only and
never mutates routing variables. Several other workflow IDs still register as
`active` in GitHub's API with no file on `main` (Vercel Preview, CodeQL
Analysis, Neon Branches, Agent PR Verify Ready, Actions Concurrency Canary,
Visual Approval Guard) — they are inert residue from deleted files and cannot
run.

## Vercel Preview Deployments

### Preview Deployment Workflow

Explicit Vercel preview deployments for a dispatched ref are handled by the `ci.yml` workflow via the `ci-pr-vercel-preview` job.

#### Features:

- Explicit preview deployments for the exact dispatched ref
- Deployment URL in the workflow output and log
- Ref-scoped concurrency controls

#### Triggers:

- Manual `CI` dispatch on the exact ref with `run_preview_deploy=true`

#### Secrets:

- `VERCEL_TOKEN` - Vercel API token
- `VERCEL_ORG_ID` - Vercel organization ID
- `VERCEL_PROJECT_ID` - Vercel project ID
- `GITHUB_TOKEN` - Automatically provided by GitHub Actions

## CI Workflow

The main CI workflow `ci.yml` is the gatekeeper for PRs to `main`. It includes:

- **Fast PR gate** (typecheck, lint, boundaries, guardrails, diff secret scan) - required on every source PR
- **Combined integration gate** (fast checks, migration policy, path-selected Web unit/build, Mac test/package, iOS unit + coverage, shared-contract integration, and model-free Promptfoo/golden evidence) - required on GitHub's exact `merge_group` SHA
- **Direct-main fallback** - reruns the complete combined-head contract when an exact successful queue proof is unavailable
- **Explicit deep evidence** (preview, Neon, E2E, Lighthouse, a11y, Storybook, smoke) - hosted manual/scheduled/event work only; never a source-PR event
- **Production release** - `production-controller.yml` owns exact CI authorization and the repo-wide FIFO; `.github/workflows/production-release.yml` owns staging, canary, promotion, observational Sentry/OAuth gates, and the only rollback job
- **Production environment binding** - production promotion targets GitHub `Production – jovie` and Vercel `production`, so `main` remains the only production release path
- **Build engine** - Next.js builds use Turbopack, while Turborepo remote cache is shared across CI and Vercel via `TURBO_TOKEN` and `TURBO_TEAM`
- **Post-deploy probes** - one hosted public-surface job uses the shared deadline-bound semantic verifier for homepage/profile/critical routes and then checks SEO; staging OAuth runs only after exact alias ownership and both staging/production click the real provider UI and observe the Better Auth catch-all plus provider redirect contract; live Lighthouse gives its third-party uploader only a private mode-0400 copy of the hash-sealed evidence set and re-proves both source and isolated identity afterward, as described by the [immutable deployment probe contract](../../docs/ci/production-deployment-probes.md); authenticated smoke uses the dedicated allowlisted identity and a fresh database-backed Better Auth OTP, fails closed before promotion, and records the actual Playwright result; the final canonical/SHA verifier runs under the production lease and blocks `Production Verified`

## Promptfoo Eval Cost Controls

Promptfoo has explicit cost lanes:

- **Deterministic evals** run through `pnpm run evals` and the `Promptfoo Evals (deterministic)` CI job. They unset live model keys, set `JOVIE_RUN_LIVE_EVALS=0`, use `cost=deterministic`, and run with `--no-share --no-write`.
- **Live evals** run only from `pnpm run evals:live`, which is wrapped by Doppler at the repo root and still fails unless `JOVIE_RUN_LIVE_EVALS=1` and `AI_GATEWAY_API_KEY` are present. The live Promptfoo lane is manual-only, concurrency 1, and uses `--no-share --no-write`.
- **Live HTTP evals** run only from `pnpm run evals:live:http`, require `JOVIE_RUN_LIVE_HTTP_EVALS=1`, `JOVIE_PROMPTFOO_EXPECT_MODEL_KEYS_DISABLED=1`, and a loopback `JOVIE_PROMPTFOO_BASE_URL`. Start the local server with `JOVIE_DISABLE_MODEL_KEYS_FOR_EVALS=1`; this lane exercises real `/api/chat` HTTP auth and persistence with deterministic no-model chat paths.
- **Live HTTP rate-limit evals** run only from `pnpm run evals:live:http:rate-limit`, require `JOVIE_RUN_LIVE_HTTP_RATE_LIMIT_EVALS=1`, `JOVIE_PROMPTFOO_EXPECT_REDIS_DISABLED=1`, `JOVIE_PROMPTFOO_EXPECT_MODEL_KEYS_DISABLED=1`, and a loopback `JOVIE_PROMPTFOO_BASE_URL`. Start the local server with `JOVIE_DISABLE_REDIS_FOR_EVALS=1` and `JOVIE_DISABLE_MODEL_KEYS_FOR_EVALS=1`; this lane is manual-only and validates fail-closed 429 headers without touching shared Redis or model providers.
- **Promptfoo eval-infrastructure-only PRs** stay on the deterministic fast source gate; generic `testing` metadata cannot fan out Neon, Lighthouse, mobile overflow, Playwright, eval, or preview deploy jobs. Path-selected deterministic evals run on the exact merge-group head (and direct-main fallback); exhaustive or live eval evidence remains explicit manual work.

Ship now / Re-evaluate when / Then:

- Ship now: path-selected deterministic evals stay model-key-free on combined heads, Promptfoo eval-infrastructure-only PRs do not fan out into heavyweight source-PR CI or preview deploys from generic `testing` metadata, every live LLM eval surface requires manual intent and concurrency 1, live HTTP route evals stay manual plus no-model, and live rate-limit evals require Redis/model-key-disabled local server mode.
- Re-evaluate when: manual live evals catch a release-blocking regression twice in 30 days or observed live eval cost stays below the agreed per-run budget for 10 consecutive runs.
- Then: add a capped scheduled or PR-gated live subset with explicit case count, concurrency 1, and per-run cost reporting.

## Linear-only intake and retired GitHub Issue automation

Linear-backed Symphony is the only canonical backlog selector. GitHub remains
authoritative for PRs, Actions, and merge-queue evidence. The historical
GitHub-Issue dispatcher and orchestrator workflows were deleted on 2026-10-12.

- **`linear-sync-on-merge.yml`**
  - Trigger: `pull_request.closed` (merged)
  - Behavior: reads the canonical Linear marker from the merged PR and transitions that issue to Done only when every linked PR is already merged or closed and the issue is not a commissioning or parent issue. Otherwise it leaves the issue open and comments with the reason.

## Main CI Health Monitor

The `main-ci-health-monitor.yml` workflow declares `8,28,48 * * * *` UTC (every
20 minutes) plus manual dispatch. It alerts `#alerts-production` when:

- A `ci.yml` run on `main` is queued/in-progress for more than 45 minutes
- The latest `main` CI run failed and remains unresolved for over 45 minutes
- No successful `main` CI has occurred for 3+ hours while merged PRs are waiting

It issues at most one failed-job rerun per exact run attempt and deduplicates
Slack alerts with an exact run/attempt artifact marker. Evidence lookups fail
closed: when run, commit, PR, or job evidence cannot be fetched, the alert and
the rerun are suppressed rather than paged on stale state. Repair of red main
is owned by the lanes fix loop, not this monitor.

## Synthetic Monitoring

The `synthetic-monitoring.yml` workflow is available via manual dispatch while its JOV-16969 production schedule and scheduled heartbeat checks are paused.

When scheduled monitoring is active, JOV-6813's dead-man check runs in the existing Automation Liveness backstop
(about every 25 minutes, driven by Production Continuity Guard; no new cron).
It reads scheduled `main` runs and the **Production Synthetic Tests** job for
the current attempt. A missed heartbeat after seven hours (six-hour interval
plus one hour of queue grace), skipped/failed/cancelled job, missing completed
job, or run stuck for over one hour sends the same failure Slack action,
webhook and `#alerts-production` channel as the canary, then fails the observer.
Unreadable evidence also alerts. Daily AI-only and manual runs cannot refresh
the heartbeat; run names identify the two schedules, with job-based fallback
for older runs. The same synthetic Linear intake reopens the stable remediation
issue on an alarm, respecting its existing intake policy. Alerts repeat on each
unhealthy observation until recovery.
The observer needs only its existing `actions: read` permission and Slack
secret. Healthy checks use two GitHub reads, occasionally a third for an
in-flight/legacy daily run (bounded to 11 reads per pass).

## Neon Database

- **Ephemeral branches** - Created only by manual dispatch or scheduled evidence lanes (never automatically per PR) as explicit, expiring exceptions carrying the `jovie-preview-env-admission/v1` contract (JOV-5941; registry: `.github/preview-env-registry.json`)
- **Cleanup** - every created branch carries a Neon-enforced TTL (`expires_in_hours`), branch creation runs `.github/actions/neon-branch-cleanup` when the project nears its branch limit, and the manual `neon-scheduled-cleanup.yml` reconciliation pass emits a `jovie-preview-env-cleanup/v1` receipt
- **Protected branch** - `main` is the production database branch
- **Restore proof** - run `neon-scheduled-cleanup.yml` with `restore_proof` to copy `main` as it was an hour ago, compare the copy with production over read-only connections, and delete the copy (`scripts/ci/neon-restore-proof.mjs`)
- **History window** - run `neon-scheduled-cleanup.yml` with `keep_history` to have Neon keep 7 days of history and read the setting back (`scripts/ci/neon-history-window.mjs`)

## Hosted Previews

- **No automatic PR previews** - the Vercel Git integration skips every non-`main`/`production` ref (`ignoreCommand` in each `vercel.json`); a PR creates zero hosted previews
- **Admitted previews** - dispatch `CI` on the exact ref with `run_preview_deploy=true`; the job emits a `jovie-preview-env-admission/v1` receipt pinned to the exact dispatched SHA
- **Cleanup** - `vercel-preview-cleanup.yml` cancels/deletes preview deployments when PRs close and emits a `jovie-preview-env-cleanup/v1` receipt

## Agent Push-to-PR Bridge

The `auto-pr-on-push.yml` workflow closes the handoff gap for agent branches
(`codex/*`, `claude/*`, `codegen-bot/*`, `linear/*`) by creating a draft PR
after a push. It enforces the same 5 open-agent-PR capacity cap before creating
new draft PRs; downstream verification and agent pipeline jobs decide when a
draft is ready and whether auto-merge is eligible. For provenance-authorized
agent PRs, manual Auto-Ready recovery can still pair the ready transition with
native auto-merge intent. The automated **Auto-Ready Agent Drafts** workflow is
currently `disabled_manually` (since 2026-07-20, verified 2026-09-20); when
active, green-source Auto-Ready undrafts a draft only after
PR Ready + required checks are SUCCESS and mergeability is CLEAN, and
The finishing agent requests native Merge when ready against the exact head.
An unchanged `ready_for_review` event never launches another CI flight.

The Product Lane Receipt (a job on `main`, steps of `PR Ready` in a merge
group) checks that the intake receipt and the locally
recorded job results name the same Actions SHA, run ID, and run attempt before
evaluating the lane results. This is defense in depth on top of the same-run
artifact download, not a response to an observed cross-run mix-up.

<!-- ci-harness:start -->
## CI Agent Harness

Generated from `.github/ci-harness/manifest.json`. Do not hand-edit this block; run `pnpm ci:harness:docs` after changing the manifest.

### Stage Contract

| Stage | Exact responsibility |
| --- | --- |
| Source PR | Deterministic path + brand classification, risk classification, `ci-fast`, exact-head coverage, unit tests the exact diff can affect (`--changed` against the merge base, aggregated into `PR Ready`), diff secret scan, and `Golden Path Lock`. `Migration Guard`, `Fork PR Gate`, and `PR Size Guard` remain separate required contexts. |
| Native merge queue | Re-run deterministic gates plus exact-head coverage on the exact `merge_group` head, then require only path-selected Web unit/build, shared-contract integration, and model-free semantic evidence. Path-selected Mac/iOS Fast Unit stays in the aggregate as forced skips (hosted macOS pool) and is not required evidence on the queue. |
| Queue-proven main | Reuse the exact successful merge-group `PR Ready` proof and skip duplicate fallback work; `ci-apple-post-queue` reclassifies the push diff and recovers deferred iOS/Mac Fast Unit when selected. |
| Direct/admin main | Fail closed through path/risk/fast/secret/migration plus every product lane selected by the exact push diff; skipped selected lanes and executed unselected lanes are invalid. |
| Production release | One reusable staging/canary/promotion/rollback DAG under one non-cancelling caller lease. |
| Post-deploy | Hosted public, auth, homepage, and explicitly provisioned Lighthouse probes settle into `Production Verified` before notification. |
| Scheduled/manual/event | Exhaustive E2E, Neon, a11y, performance, eval, visual, slop, brand, and repair/report loops. |

### Tiers

| Tier | Purpose | Merge-gate jobs |
| --- | --- | --- |
| Source Fast Gate | Cheap deterministic checks required on each source PR and repeated on the synthetic combined head. | `Path Changes` (both), `ci-fast` (both), `Secret Scan (gitleaks + trufflehog)` (both), `Golden Path Lock` (both), `Visual Snapshot Compare` (merge-group), `Visual Snapshot Compare (homepage)` (merge-group), `Visual Snapshot Compare (marketing DOM)` (merge-group), `Visual Snapshot Compare (marketing routes)` (merge-group), `Migration Guard` (both), `Unit Tests` (merge-group) |
| Structural Contract | Mechanical architecture, workflow, docs, and repo-rule checks. | `CI Risk Classifier` (both) |
| Exact-Head Coverage | Meaningful V8 coverage and a 60% changed-line ratchet on exact source and synthetic combined heads, with no untrusted-code secrets; nightly retains the global risk-surface debt check. | `Exact-head Coverage` (both) |
| Explicit Deep Evidence | Manual, scheduled, or event-driven deep evidence that never starts from or delays ordinary PR Ready. | none |
| Preview Evidence | Hosted manual/event visual, a11y, performance, and preview evidence outside the source-PR event. | none |
| Combined Integration | Affected unit, parallel hosted build-plus-layout, Ovie build, Ovie typecheck, and Storybook surface workspaces, and model-free semantic evals for GitHub's exact merge-group head. Path-selected Xcode/Mac Fast Unit stays listed as merge-group needs but is forced skip on the queue (hosted macOS pool) and recovered on queue-proven main via ci-apple-post-queue. | `Blog Content Qualification` (both), `Build + Layout (combined)` (merge-group), `Ovie Build (combined)` (merge-group), `Ovie Typecheck (combined)` (merge-group), `Storybook Surface Matrix (combined)` (merge-group), `iOS Fast Unit + Coverage (combined)` (merge-group), `Mac Build + Test (combined)` (merge-group), `Cross-Product Integration (combined)` (merge-group), `Promptfoo Evals (deterministic)` (merge-group), `Golden Eval Set (deterministic)` (merge-group), `Lighthouse (dashboard gate)` (merge-group), `Lighthouse (onboarding gate)` (merge-group), `Database Certification (isolated Neon)` (merge-group) |
| Production Release | Each exact successful main CI attempt feeds one fixed production-mutation FIFO from authorization through staging, promotion, centralized rollback, immutable probes, canonical proof, marker, and best-effort notification; one hosted monitor retry is bounded to controller attempt 1. Lineage is forward-only: after authorization a generation that is still an ancestor of main ships even though main advanced, yields only to a generation already queued behind it, and never yields once main has carried unshipped commits past the starvation bound (release-lineage-gate.sh, 90 min). | none |
| Post-deploy Verification | Hosted public, homepage, and Lighthouse probes target the immutable release URL under the controller lease; authenticated exact-build smoke uses one allowlisted Better Auth identity and a fresh protected verification-store OTP before promotion, while public Better Auth/OAuth gates remain blocking. JOV-INV-033 rescans Done-sprint HTML (JOV-6218 pricing truth, JOV-6260 directory hygiene) against that same URL before the `Production Verified` marker. When a controller generation is superseded before those in-lease probes run, a read-only follow-up re-probes the landed canonical production deployment outside the lease. The five-minute continuity guard also reports production-stale (main has carried unshipped commits for 2 h) to the founder Slack path without admitting a provider-recovery task. | none |
| Scheduled Cleanup | Report-first cleanup loops for flakes, coverage drift, harness health, and main-CI repair. | none |

### Merge Gates

Source `PR Ready` may require only `source-pr`/`both` jobs below. Merge-group `PR Ready` may require only `merge-group`/`both` jobs. Informational evidence stays out of both required aggregates.

| Job | Gate stage | Tier | Local remediation command |
| --- | --- | --- | --- |
| `Path Changes` | both | fast-gate | `git diff --name-only origin/main...HEAD` |
| `ci-fast` | both | fast-gate | `pnpm run typecheck && pnpm run biome:check && pnpm component-ship-gate` |
| `Blog Content Qualification` | both | combined-integration | `node scripts/run-affected-tests.mjs --base origin/main` |
| `CI Risk Classifier` | both | structural-contract | `pnpm ci:harness:check` |
| `Secret Scan (gitleaks + trufflehog)` | both | fast-gate | `./scripts/security/scan-secrets.sh ci-pr origin/main` |
| `Golden Path Lock` | both | fast-gate | `node scripts/golden-path-lock.mjs merge-gate` |
| `Visual Snapshot Compare` | merge-group | fast-gate | `node scripts/visual-snapshot-compare.mjs compare` |
| `Visual Snapshot Compare (homepage)` | merge-group | fast-gate | `node scripts/visual-snapshot-compare.mjs compare` |
| `Visual Snapshot Compare (marketing DOM)` | merge-group | fast-gate | `cd apps/web && pnpm exec playwright test tests/product-screenshots/route-dom-certification.spec.ts --config=playwright.config.screenshots.ts --project=screenshots --workers=1 --retries=0 -g 'deliberate-red|certifies every marketing route'` |
| `Visual Snapshot Compare (marketing routes)` | merge-group | fast-gate | `cd apps/web && pnpm exec playwright test tests/product-screenshots/marketing-routes.spec.ts --config=playwright.config.screenshots.ts --project=screenshots --workers=4 --retries=0` |
| `Migration Guard` | both | fast-gate | `cd apps/web && ./scripts/check-migrations.sh && ./scripts/validate-migrations.sh` |
| `Unit Tests` | merge-group | fast-gate | `pnpm --filter=@jovie/web run test:fast` |
| `Exact-head Coverage` | both | exact-head-coverage | `pnpm --filter @jovie/web test:coverage && node scripts/check-changed-test-coverage.mjs --base <base-sha> --head <head-sha>` |
| `Build + Layout (combined)` | merge-group | combined-integration | `pnpm run build:web && pnpm --filter @jovie/web exec playwright test tests/e2e/hud-scroll.spec.ts --config=playwright.config.noauth.ts --project=chromium` |
| `Ovie Build (combined)` | merge-group | combined-integration | `pnpm --filter @jovie/ovie build` |
| `Ovie Typecheck (combined)` | merge-group | combined-integration | `pnpm --filter @jovie/ovie typecheck` |
| `Storybook Surface Matrix (combined)` | merge-group | combined-integration | `pnpm --filter @jovie/web exec playwright test tests/e2e/storybook-elevation.spec.ts tests/e2e/storybook-input.spec.ts --config=playwright.config.storybook.ts --project=chromium` |
| `iOS Fast Unit + Coverage (combined)` | merge-group | combined-integration | `pnpm run ios:lint && bash apps/ios/scripts/run-unit-tests.sh && bash apps/ios/scripts/check_coverage.sh` |
| `Mac Build + Test (combined)` | merge-group | combined-integration | `pnpm run macos:test && pnpm run macos:build && pnpm --filter @jovie/desktop run typecheck && pnpm --filter @jovie/desktop run test` |
| `Cross-Product Integration (combined)` | merge-group | combined-integration | `pnpm --filter @jovie/auth-routing test && pnpm --filter @jovie/action-contracts test && pnpm --filter @jovie/audio-contracts test && pnpm --filter @jovie/release-channel-contracts test && pnpm --filter @jovie/preflight test` |
| `Promptfoo Evals (deterministic)` | merge-group | combined-integration | `pnpm run evals` |
| `Golden Eval Set (deterministic)` | merge-group | combined-integration | `pnpm run evals:golden` |
| `Lighthouse (dashboard gate)` | merge-group | combined-integration | `pnpm --filter=@jovie/web run test:lighthouse:dashboard:pr` |
| `Lighthouse (onboarding gate)` | merge-group | combined-integration | `pnpm --filter=@jovie/web run test:lighthouse:onboarding:pr` |
| `Database Certification (isolated Neon)` | merge-group | combined-integration | `pnpm --filter=@jovie/web run test:truth` |

### Risk Signals and Opt-in Evidence

Sensitive changes are classified deterministically on source PRs. Smoke and preview are routing signals for hosted manual, scheduled, or event-driven evidence; no PR label allocates a heavy source-event lane. The generic `testing`, `deep-ci`, `launch-candidate`, and `deploy-preview` labels have no CI fan-out semantics.

| Surface | Level | Smoke | Preview | Blocks unattended auto-merge |
| --- | --- | --- | --- | --- |
| CI and workflow control plane | high | yes | yes | no |
| Agent control plane | high | yes | no | no |
| Auth and identity | high | yes | yes | no |
| Activation, AI, and background data flows | high | yes | yes | no |
| Billing and money movement | high | yes | yes | no |
| Database and migrations | high | yes | no | no |
| Proxy and middleware | high | yes | yes | no |
| Environment and runtime config | high | yes | yes | no |
| Public UI and profile surfaces | medium | no | yes | no |
<!-- ci-harness:end -->
