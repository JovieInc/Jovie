# JOV-16231 — Target CI architecture (under-2-minute source gate)

**Status:** Phase 1 specification (implementation PR follows).
**Owner:** Tim White (product approval for post-merge moves).
**Linear:** [JOV-16231](https://linear.app/jovie/issue/JOV-16231).
**Cutover gate:** Native merge queue hard cutover lands first ([#30246](https://github.com/JovieInc/Jovie/pull/30246) / JOV-18432: `max_entries_to_merge: 3`, single-writer semantics). This spec assumes that queue policy is live before the CI topology flip.

## Mission

Reduce **required** pull-request and merge-queue validation so the critical path stays **under two minutes p50 per required job** on hosted runners, without new spend, without weakening security/payments/auth/checkout proof, and with a **one-time hard cutover** (no long dual-running admission topology).

North star from [`docs/PR_FLOW.md`](../PR_FLOW.md): cheap source proof on the PR; combined-head and exhaustive depth on `merge_group` and post-merge schedules — but current Source Validation still mirrors merge-queue heaviness on every PR head.

**Strategic horizon (Tim, 2025-12-29 4:20 PM PT):** at some point **CI stops being the primary gate** and **the model self-verifies** before code exists on the wire. That end state is the **tomorrow** target, not something this document ships today. **Phase 2 cutover** (this program) is still a **one-time hard switch** to a **thin, fast CI backstop** (≤2 min p50 per required PR job). The section [Path from CI-as-gate → agent self-verification](#7-path-from-ci-as-gate--agent-self-verification) describes how the backstop keeps shrinking without breaking [hard constraints](#hard-constraints-non-negotiable).

---

## Hard constraints (non-negotiable)

| Constraint | Spec interpretation |
| --- | --- |
| **No paid runners / no new spend** | Stay on existing `ubuntu-24.04` / `jovie-runner` / merge-gate pool; no larger runners, no paid concurrency purchases. Wins come from sharding, caching, path filters, supersede-cancel, and moving work off the required path. |
| **Never remove or weaken** security, payments, login, or checkout tests | Those suites remain in the repo; required **pre-merge** surface may shrink only where **post-merge / merge_group** still runs equivalent or stricter proof (documented per move with Tim approval). Mock external APIs; no live third-party calls in required gates. |
| **Tests mock external APIs; critical paths only** | Required gates use hermetic fixtures; network-class tests stay in post-merge matrix unless already hermetic. |
| **Invariants as positive pre-generation rules** | At cutover, extend [`AGENTS.md`](../../AGENTS.md) / [`docs/agents/ci-and-checks.md`](../agents/ci-and-checks.md) with the new admission contract (what is required on PR vs merge_group vs main). Implementation PR for CI YAML; AGENTS.md shard can land with cutover PR or immediately after — listed in [cutover runbook](#cutover-runbook). |
| **No weakening guards** | Do not skip, quarantine, or loosen required checks to go green; quarantine is **time-bounded flake containment** with ratcheted removal, not permanent deletion. |

---

## Baseline measurement (re-measured 2026-12-30 UTC)

### Methodology

| Field | Value |
| --- | --- |
| Repository | `JovieInc/Jovie` |
| API | GitHub Actions REST (`gh api`), workflow runs + per-run jobs |
| Window | **Most recent 20 completed runs** per category (not calendar-filtered; user reference was Dec 29 4PM PT — live numbers moved slightly) |
| Run wall clock | `updated_at − run_started_at` per workflow run |
| Job duration | `completed_at − started_at` per job; **skipped** jobs excluded from job percentiles |
| **PR Ready SLO (enrollment)** | `PR Ready` check **`completed_at − created_at` on attempt 1** (see `scripts/lib/ci-gate-timing.mjs`), including runner queue + **fleet-rules-evidence** poll in `ready` (`EVIDENCE_WAIT_SECONDS`, default up to 240s) |
| Per-job ≤ 2 min target | **Job execution** p50 unless a row names **check wall** explicitly |
| Workflows | Source Validation (id `369845917`, `pull_request`); CI (id `178737329`, `merge_group` and `push`/`main`) |
| Raw artifact | Project store: `/cursor/stores/bc-6a0b420c-7d14-594c-a8f3-8bc83881cd1e/internal/jov-16231-gha-baseline-2026-12-30.json` |

### Summary vs user reference (Dec 29 4PM PT, last 20)

| Category | Metric | User reference | **Live 2026-12-30** | Fail rate |
| --- | --- | --- | --- | --- |
| Source Validation (`pull_request`) | Run wall p50 / p90 (min) | 6.12 / 8.07 | **5.64 / 7.74** | **6 / 20** (30%) |
| CI (`merge_group`) | Run wall p50 / p90 (min) | 8.63 / 10.27 | **8.77 / 10.29** | 3 / 20 |
| CI (`push` `main`) | Run wall p50 / p90 (min) | 1.25 / 4.30 | **1.26 / 4.45** | 0 / 20 |
| SV jobs skipped / run | — | — | **~4%** (median) | — |
| CI MG jobs skipped / run | — | — | **~46%** | — |
| CI main jobs skipped / run | — | ~65/74 | **~90%** | — |

### Per-job baseline — Source Validation (PR), top critical-path jobs

Sorted by p50 duration (minutes); `n` = samples across 20 runs.

| Job (Actions name) | p50 | p90 | n |
| --- | ---: | ---: | ---: |
| Affected Unit Tests (remaining-3/3) | 5.15 | 6.46 | 15 |
| Affected Unit Tests (remaining-1/3) | 4.82 | 6.85 | 15 |
| Rendered UI … Capture changed UI | 3.98 | 5.89 | 13 |
| Security Evidence | 3.18 | 4.28 | 15 |
| Affected Unit Tests (remaining-2/3) | 2.93 | 3.62 | 15 |
| Source Validation (control-contracts) | 2.32 | — | — |
| Affected Source Contracts (4/8) | 2.28 | — | — |
| Exact-head Coverage (build) | 2.17 | — | — |
| Affected Unit Tests (1/8) … (8/8) | 1.3–2.0 | — | — |

**Failure concentration (6 failed SV runs):** failures cluster on **Affected Unit Tests** shards, **Affected Source Contracts** shards, and the **PR Ready** aggregate — consistent with real test/regression reds rather than infra-only flakes in this window.

### Per-job baseline — CI merge_group (top)

| Job | p50 (min) | p90 (min) |
| --- | ---: | ---: |
| ci-fast (remaining shard 3/3) | 6.43 | — |
| Database Certification (isolated Neon) | 6.28 | — |
| Storybook Surface Matrix (combined) (1–4) | ~4.6–5.1 | — |
| Unit Tests (k/14) | ~4.6–5.1 | — |
| ci-fast (remaining shard 1/3) | 4.88 | — |

### Per-job baseline — CI main push

Most jobs skipped (path selection). Dominant cost when iOS post-queue runs: **iOS Fast Unit + Coverage** p50 **18.2 min** (scheduled/post-queue recovery, not PR-required).

---

## Current required checks (ruleset `10512119`)

Live ruleset (2026-12-30) — **branch protection aggregates only**:

1. `PR Ready`
2. `Migration Guard`
3. `Fork PR Gate`
4. `PR Size Guard`
5. `Company guards`
6. `check-vercel-function-size`

Merge queue parameters today: `max_entries_to_build: 4`, `max_entries_to_merge: **10**` (target cutover: **3** per #30246).

`ci.yml` does **not** trigger on `pull_request`; source PR proof is entirely **Source Validation** → `PR Ready` job (see [`.github/BRANCH_PROTECTION.md`](../../.github/BRANCH_PROTECTION.md)).

---

## Target architecture overview

```mermaid
flowchart LR
  subgraph premerge [Required pre-merge]
    PR[PR open / sync]
    SV[Source Validation slim]
    MG[merge_group CI]
    PR --> SV
    PR --> MG
  end
  subgraph postmerge [Post-merge / async]
    MAIN[main push path-gated]
    SCHED[scheduled / dispatch]
    MAIN --> DEPTH[Full unit / E2E / Storybook / Neon / visual]
    SCHED --> DEPTH
  end
  MG -->|squash merge| MAIN
```

### Design principles

1. **`PR Ready` = bounded fan-in** — default target **≤ 2.0 min job-execution p50** on parallelizable lanes; **honest exceptions** for monolithic work ([§3](#3-per-job-time-budgets-and-engineering-levers-p50--20-min)); enrollment wall clock must still hit **≤ ~2 min p50** on slim PR SV after cutover by shrinking fan-in and amortizing fleet poll — not by claiming every MG job shard drops below 2 min in one PR.
2. **Merge queue proves combination** — keep combined-head checks that catch cross-PR breakage; shrink overlap with source PR via [JOV-13081](https://linear.app/jovie/issue/JOV-13081) reuse where tree-equal.
3. **Post-merge owns depth** — exhaustive suites, full web unit matrix, macOS/iOS simulators, Lighthouse dashboards, full Storybook matrix, E2E full browser matrix (`e2e-full-matrix.yml`), CodeQL/nightly security depth (per [`MERGE_QUEUE.md`](../../.github/MERGE_QUEUE.md)).
4. **Positive invariants** — `scripts/invariants/ci-test-topology.mjs`, `.github/workflows/ci-duration-ratchet.yml`, and merge-queue contract tests ratchet regressions.

---

## 1) Final required-check list

### A. GitHub ruleset contexts (unchanged names at cutover)

Keep the **six aggregate contexts** so merge wiring and Fleet docs stay stable; change **job inventories** inside workflows, not check names on day one.

| Context | `pull_request` | `merge_group` | Notes |
| --- | --- | --- | --- |
| **PR Ready** | `source-validation.yml` → `ready` | `ci.yml` → `ci-merge-group-ready` | Single aggregate per stage |
| **Migration Guard** | `source-validation.yml` → `migration` | `drizzle-migration-guard` + re-emit | Path-gated to schema/migration paths |
| **Fork PR Gate** | `source-validation.yml` (deterministic lane) | Member policy in admission | External fork human gate |
| **PR Size Guard** | deterministic lane | Member revalidation | Mechanical size cap |
| **Company guards** | `company-guards.yml` | same workflow `merge_group` | Pin from `JovieInc/ci` |
| **check-vercel-function-size** | `check-vercel-function-size.yml` (PR job) | merge_group sibling job | 250 MB serverless ratchet |

### B. Internal jobs that must pass for `PR Ready` — **directional** inventories (Phase 2 must job-map)

Phase 2 ships only with the [job migration matrix](#phase-2-implementation-prerequisites) and [queue-parity disposition](#d-queue-parity-gap_baseline-and-merge-queue-first-check). Numbers below are **targets**, not claims that today’s workloads already fit.

**Source PR (`source-validation.yml`) — target fan-in after cutover**

| Lane | Target shape | p50 target (execution) |
| --- | --- | ---: |
| Base resolver | `Resolve source validation base` (unchanged) | ≤ 0.5 min |
| Deterministic | **Keep eight lanes** (`types`, `test-types`, `stories-scripts`, `lint`, **`components`**, `control-contracts`, `cli`, `workflows`) — **do not** collapse into one job without a measured decomposition; overlap lanes via path gates where safe | each ≤ 2.0 min **or** explicit Tim-approved move (§2) |
| `components` Playwright | Signup walk, pending-artist dashboard, onboarding recovery (**path-gated** via `steps.signup`) — **must remain** on PR or move only with equivalent MG + [`money-path.md`](../ci/money-path.md) proof | bounded by signup gate |
| Unit / parity | **Faster** twins where [`merge-queue-parity.json`](../../.github/merge-queue-parity.json) still requires PR proof — or **shrink `GAP_BASELINE`** in the same PR that removes a twin ([§1D](#d-queue-parity-gap_baseline-and-merge-queue-first-check)) | ≤ 2.0 min per shard where parallelizable |
| Security Evidence | Keep **full-blob history** + scanner steps today; cutover optimizes cache/checkout — **do not** drop `golden-path-lock`, `security-gate`, or `dependency-review` without §2 approval | baseline **3.2 min** p50 → target TBD in matrix |
| Coverage | Path-gated; parity file maps MG shards ↔ SV `#coverage` | ≤ 2.0 min when run |
| Visual / Storybook / a11y | Remove from **PR Ready fan-in** only per §2 + Tim | — |
| `ready` | Fleet evidence wait **unchanged** (`cancel-in-progress: false` on SV — **never** flip to true); budget fleet poll in **PR Ready wall**, not job-only math | see metrics |

**Merge group (`ci.yml` → `ci-merge-group-ready`) — target fan-in**

| Lane | Keep required? | p50 reality / target |
| --- | --- | --- |
| Admission + supersede + secret scan + golden-path lock | Yes | ≤ 2.0 min execution where parallelizable |
| `ci-fast` (typecheck + remaining shards) | Yes; JOV-13081 skip when tree matches | remaining shards baseline **4.9–6.4 min** — Phase 2 **split work**, not fewer shards |
| `ci-unit-tests` | Yes — **keep 14 shards** (or **raise** count); **never shrink** shard count without cutting tests or a shadow skip proof ([`affected-only-merge-group-ci.md`](../ci/affected-only-merge-group-ci.md)) | baseline **~4.6–5.1 min** p50/shard |
| `neon-db` | Path-gated | **Exception:** baseline **6.3 min** p50 — ephemeral Neon; target **≤ 4 min** via cache/migrate parallelism or Tim-approved post-merge promotion with fail-closed staging gate |
| `ci-build-layout` | Path + product lane | **Exception:** baseline **~2.7 min** p50 — single Next build; target split compile vs certify or accept &gt; 2 min with written justification |
| Storybook / visual / cross-product | Path-gated; deps include `main-queue-provenance` where today | storybook shards baseline **~4.6–5.1 min** when selected |
| **`ci-e2e-smoke`** | Today: **`workflow_dispatch` only** (“E2E Smoke (manual)”) — **not** on `merge_group` | If auth/checkout smoke stays required: **new `merge_group` job** (hermetic, Neon-free or pooled) — design in Phase 2 matrix |
| Lighthouse PR lanes | Out of MG fan-in per §2 | post-merge / main push |
| iOS/macOS | `ci-apple-post-queue` on main when queue-proven | existing |

### D. Queue parity (`GAP_BASELINE`) and merge-queue-first-check

[`/.github/merge-queue-parity.json`](../../.github/merge-queue-parity.json) is enforced by [`scripts/lib/queue-parity.mjs`](../../scripts/lib/queue-parity.mjs) and [`scripts/ci-workflow-topology.test.mjs`](../../scripts/ci-workflow-topology.test.mjs). **`GAP_BASELINE` may only shrink** — no new `gap` exemptions without policy change (JOV-17595).

**Rule:** You cannot drop an SV twin listed in `parity` (e.g. `ci-fast-typecheck` ↔ `unit`, `ci-fast-remaining-shards` ↔ `unit`, ovie/evals/coverage twins) without **one** of:

| Option | Phase 2 requirement |
| --- | --- |
| **(a) Keep PR proof, run faster** | Same `command` in parity file; optimize execution only |
| **(b) Remove from PR and MG** | Move to post-merge + update parity + full-gate manifest + [`money-path.md`](../ci/money-path.md) staging/production gates; Tim §2 approval |
| **(c) Shrink baseline** | Edit `merge-queue-parity.json` + frozen contract tests + **document MG first-failure budget** vs [#30246](https://github.com/JovieInc/Jovie/pull/30246) **&lt;15% merge-group failure rate** criterion |

Queue parity philosophy ([`MERGE_QUEUE.md`](../../.github/MERGE_QUEUE.md)): **the queue is a re-check, not a first check** — shifting first failures into `merge_group` without (c) risks batch ejections under `HEADGREEN` (`max_entries_to_build: 4` today).

### C. Ruleset changes at cutover

- **No new required context names** in phase 2 implementation PR unless a check splits for GitHub UI clarity (prefer not).
- Update [`.github/BRANCH_PROTECTION.md`](../../.github/BRANCH_PROTECTION.md) job inventory tables to match target fan-in.
- Refresh fixture [`scripts/lib/__tests__/fixtures/main-ruleset-10512119.json`](../../scripts/lib/__tests__/fixtures/main-ruleset-10512119.json) only when live API changes (queue `max_entries_to_merge: 3` with #30246).
- `Merge Queue Ruleset Verify` / `scripts/lib/merge-queue-guard.mjs` must pass with observed queue parameters.

---

## 2) Pre-merge vs post-merge split

Each row is a **separate decision** for Tim: moving off required pre-merge or narrowing PR fan-in.

| Workload | Today (required path) | Proposed placement | Risk if moved / deferred | Tim approval |
| --- | --- | --- | --- | --- |
| MQ parity unit shards (`remaining-*`, `typecheck-*`, ovie twins) on Source Validation | PR `unit` matrix + [`merge-queue-parity.json`](../../.github/merge-queue-parity.json) | **(a) faster PR proof**, **(b) post-merge with gates**, or **(c) shrink `GAP_BASELINE`** — not “MG only” without §1D | MG first-failure rate vs #30246 **15%** budget; batch eject | **Required** |
| Rendered UI / `pr-visual-review` | PR `visual` → PR Ready | **Post-merge** on main + optional MG path gate for marketing/homepage | UI regressions merge before pixel proof; **mitigated** by path-gated MG visual jobs + nightly Storybook | **Required** |
| PR axe / Storybook manual a11y on SV | PR `a11y` | **Post-merge** + MG Storybook when `run_storybook_a11y` | A11y regressions on rarely-touched routes; **mitigated** by MG storybook + scheduled matrix | **Required** |
| Exact-head coverage full build | PR coverage lane | **Receipt + MG `ci-exact-head-coverage`** | Coverage holes on PR-only paths; MG combined head still runs shards | **Required** |
| Full 8× guard-unit + 8× source-contracts on every PR | PR matrix | **≤2 affected shards** + full matrix on MG | Missed shard-specific flake on PR; MG catches before land | **Required** |
| Lighthouse PR lanes (dashboard/onboarding/admin/chat) | MG / optional PR | **Main push advisory** only (JOV-17045 pattern) | Perf regressions ship; production controller + canary | **Required** |
| E2E smoke / admin / migrate / broad e2e | `ci-e2e-smoke` is **`workflow_dispatch` only** today (not MG) | **New `merge_group` hermetic smoke job** if required on critical paths; wire [`money-path.md`](../ci/money-path.md) / Golden Path / `staging-checkout-certification.yml` | Checkout/login break could ship without MG smoke | **Required** |
| Database Certification (Neon isolated) | MG when DB paths | Stay MG; **not** on slim SV | DB breakage on combined head | Note only |
| CodeQL / full security scan | Post-merge nightly | Unchanged | Vuln window until nightly | Already post-merge |
| iOS simulator UI / TestFlight depth | Main / manual | Unchanged | Mobile-only regressions | Already post-merge |
| `ci-duration-ratchet` / Shipping SLO | Scheduled | Unchanged | Observability only | Note only |
| Fleet merge-queue yield workflows | Async | Unchanged | Throughput | Note only |

---

## 3) Per-job time budgets and engineering levers (p50 ≤ 2.0 min)

### Concurrency and heap (hard ceiling)

- Org **hosted runner concurrency ~60** jobs ([`MERGE_QUEUE.md`](../../.github/MERGE_QUEUE.md)); SV ~46 jobs/run + MG ~94 jobs/run. **More shards ≠ faster wall clock** when concurrency saturates — runner pickup delay shows up in **PR Ready** `completed_at − created_at`.
- [`JOV-INV-043`](../../scripts/invariants/ci-test-topology.mjs) / `scripts/ci-test-topology-guard.mjs`: Vitest workers capped; **typecheck lanes serialize** on 16 GB — overlapping heavy typecheck jobs is invalid.
- **Policy:** Prefer **less required work** and **path gating** over blind shard doubling on free runners.

### Jobs with baseline p50 &gt; 2 min (honest exceptions until Phase 2 proves otherwise)

| Job | Baseline p50 (min) | Cutover stance |
| --- | ---: | --- |
| `ci-fast (remaining shard 3/3)` | 6.43 | Split **commands** inside shard / peel heavies (JOV-16231 in flight); not fewer shards |
| `Database Certification (isolated Neon)` | 6.28 | Exception or post-merge with staging gate (Tim §2) |
| `Unit Tests (*/14)` | ~4.6–5.1 | Keep 14+ shards; affected-only on MG needs shadow proof per [`affected-only-merge-group-ci.md`](../ci/affected-only-merge-group-ci.md) |
| `Storybook Surface Matrix (*)` | ~4.6–5.1 | Path-gated; failure RCA in §4 |
| `Security Evidence` | 3.18 | Optimize history fetch + cache; no step drops without §2 |
| `ci-build-layout` | ~2.7 | Exception or split build vs certify |

**SV PR enrollment target** remains **1.6–1.9 min wall** by **removing lanes from PR fan-in** (§2), **metadata reuse**, and **supersede-cancel** — not by asserting every MG job drops below 2 min in one change.

**Global levers (all required jobs)**

| Lever | Implementation owner | Notes |
| --- | --- | --- |
| Superseded-run cancel | `cancel-superseded` job | **`source-validation.yml` `cancel-in-progress: false` is intentional** — do **not** set `cancel-in-progress: true` (wedges admission on concurrent `synchronize` + `edited`) |
| Path filters / affected scope | `ci-path-changes`, `ci-fast-lanes.mjs`, `run-affected-tests.mjs` | JOV-16231 peel/tip-pack work in flight |
| Turbo + R2 cache RO on PR | `CF_TURBO_*` env | No signing key on PR (JOV-17604) |
| Shard / peel tuning | Unit + ci-fast remaining | **Increase** shards or **peel** heavy commands — never **reduce** MG unit shard count without test removal |
| Test pruning | `run-affected-tests.mjs`, hygiene scope | Full tree on `merge_group` / main ([`test-hygiene-scope.mjs`](../../scripts/lib/test-hygiene-scope.mjs)) |
| Hosted runner class | `vars.RUNNER_*`, `MERGE_GATE_POOL` | **No new spend** |

**Issue ownership reassigned to JOV-16231 (implementation tracking)**

| Linear | Scope in this program |
| --- | --- |
| [JOV-13070](https://linear.app/jovie/issue/JOV-13070) | Merge-group / source parity and skip semantics |
| [JOV-18423](https://linear.app/jovie/issue/JOV-18423) | CI fast-lane / control stage ordering |
| [JOV-17129](https://linear.app/jovie/issue/JOV-17129) | Fleet yield + queue throughput guards |
| [JOV-18424](https://linear.app/jovie/issue/JOV-18424) | Source admission / aff tip-pack / script contracts |
| [JOV-18425](https://linear.app/jovie/issue/JOV-18425) | Duration ratchet + Shipping SLO evidence hooks |

**Projected durations after cutover (honest model — validate in first 48h post-flip)**

| Stage | Today p50 wall | Target p50 wall | Target p90 wall |
| --- | ---: | ---: | ---: |
| Source Validation / PR Ready path | 5.6 min | **1.6–1.9 min** | **≤ 3.0 min** |
| CI merge_group / PR Ready | 8.8 min | **4.5–5.5 min** | **≤ 7.0 min** |
| CI main push (unchanged philosophy) | 1.3 min | **≤ 1.5 min** | **≤ 4.5 min** |

Merge_group **check wall** remains above 2 min by design (combined-head proof). **Per-job** execution targets ≤ 2 min where parallelizable; monolithic jobs use the [exceptions table](#jobs-with-baseline-p50--2-min-honest-exceptions-until-phase-2-proves-otherwise).

---

## 4) Source Validation flakes — root cause and quarantine policy

### Baseline failure RCA (20-run sample, 2026-12-30 JSON)

| Signal | Count / note | Interpretation |
| --- | --- | --- |
| SV run failures | 6/20 | Clustered **unit + source-contract shards + PR Ready** — reads as **real test/regression reds** on active branches, not infra-only |
| Top failing job names | `Affected Unit Tests (3/8)`, `remaining-*`, `Affected Source Contracts (4/8)` | Aligns with **heavy parity shards** on critical path |
| MG failures | 3/20 | Includes **Storybook Surface Matrix (combined) (5)** in sample — treat as **product/story flake or real red**; Phase 2 must not hide behind quarantine on MG-blocking path without deflake lane |
| `deterministic (components)` signup walk | Path-gated (`steps.signup`) | Dropping or collapsing `components` lane risks **silent auth/signup** regressions — see §1B |

### Observed failure mode (Dec 2025–Dec 2026 window)

1. **Controller-hop / metadata re-runs** — `pull_request` types include `edited` and label events; GitHub re-executes the workflow ([`source-validation.yml`](../../.github/workflows/source-validation.yml) header). Verdict reuse (`source-base` metadata) reduces work but does not eliminate matrix fan-out when reuse misses.
2. **PR Ready critical path = slowest unit shard** — `remaining-*` parity twins dominate p50 (**5+ min**). Any shard failure fails the aggregate; recent failures hit multiple unit/contract shards together (likely real test failures, not infra).
3. **Checkout / tip-pack races** — Aff guard-unit and typecheck parity historically lost minutes to promisor fetch / unshallow (CI-104/108; JOV-16231 fixes in flight).
4. **Fleet evidence deferral** — First attempt may wait on `fleet-rules-evidence.yml` (documented; not a flake, wall-clock cost).
5. **Quarantine misuse risk** — `quarantine-ledger.mjs` affects unit retries; expanding quarantine to silence reds violates hard constraints.

### Quarantine policy

**Today:** [`quarantine-ledger.mjs`](../../.github/scripts/quarantine-ledger.mjs) emits **unit test excludes + default retry count** on SV/MG unit lanes — no automatic 14-day expiry or critical-path denylist in repo.

**Target (Phase 2 implementation, not this doc PR):**

| Rule | Detail |
| --- | --- |
| Entry | Flake confirmed: **same test**, **≥3 failures / 7 days**, clean re-run without code change; Linear `ci-flake` issue |
| Ledger | Entry with **expiry ≤ 14 days** + issue link; CI ratchet fails stale entries |
| CI behavior | Quarantined tests: **skip on PR shards only**; **always run unquarantined on merge_group**; optional **non-blocking deflake** lane for evidence |
| Forbidden | Security, payments, auth, checkout, signup-walk specs |
| MG blocking | **Do not** quarantine tests that are the sole MG proof for a moved-off-SV check |

---

## 5) Full-gate parity definition and ratchets

### Definition

**Full-gate parity** means: every test/assertion that ran on the **pre-cutover** required path for a given path class (web product, scripts, DB, iOS, etc.) still runs **at least once** before or at **`main` activation** — on `merge_group`, `push` to `main`, or a scheduled workflow — within **24 hours** of merge.

| Path class | Full-gate owner workflow(s) |
| --- | --- |
| Web unit + contracts | MG `ci-unit-tests` + `ci-fast` structural |
| Auth / checkout / payments | MG hermetic smoke + post-merge E2E matrix (risk-triggered) |
| Visual / marketing | MG visual jobs + main Lighthouse/Storybook schedules |
| DB / migrations | MG `neon-db` + `drizzle-migration-guard` |
| Serverless size | `check-vercel-function-size` PR + MG |
| Company canon | `company-guards.yml` all events |

### Measurement

1. **Parity manifest** — extend `scripts/lib/source-validation-manifest.mjs`; Phase 2 adds a generated JSON fixture under `scripts/lib/__tests__/fixtures/` recording `{ check_id, pr_required_pre, pr_required_post, mg, main, schedule }`.
2. **Weekly diff** — Phase 2 adds a `pnpm ci:control:test` module that fails if any pre-cutover required check loses its merge_group, main, or schedule successor.
3. **Duration ratchet** — `.github/workflows/ci-duration-ratchet.yml` + [`docs/metrics/shipping-slo-baseline.json`](../metrics/shipping-slo-baseline.json) (canonical gate evidence); per-job p50/p90 tracked separately from aggregate **PR Ready** wall; **regression &gt; 10% vs 7-day median** opens `ci-slo` issue.
4. **Merge queue contract** — `ci-fast-merge-queue-compatibility.test.mjs` + `merge-group-token-budget.test.mjs` stay mandatory on every CI change PR.

---

## 6) Cutover runbook

** Preconditions**

- [ ] #30246 merged: `max_entries_to_merge: 3`, single-writer queue live; **MG failure-rate gate** understood (&lt;15% criterion).
- [ ] [Phase 2 prerequisites](#phase-2-implementation-prerequisites) complete (job matrix, parity disposition, smoke job design).
- [ ] Implementation PR green on own head (workflows + scripts + invariant fixtures).
- [ ] Tim sign-off on [post-merge table](#2-pre-merge-vs-post-merge-split) rows marked **Required**.
- [ ] Set repo var **`QUEUE_FREEZE=1`** (or documented freeze lever) before topology change; communicate **≤ 45 min** enrollment pause.

** Steps (one maintenance window — expected freeze **≤ 45 min** queue pause)**

1. Announce in `#eng`: hard CI topology flip; **`QUEUE_FREEZE=1`**; park optional (queued PRs already in flight finish).
2. Let native merge queue empty (stall guard — [JOV-INV-051](https://linear.app/jovie/issue/JOV-INV-051)).
3. **Tag parent:** `git tag pre-jov-16231-cutover <parent-of-cutover-merge-commit>` on `main` **before** merge (rollback YAML = **parent**, not cutover HEAD).
4. Merge implementation PR via queue (dogfood new topology on self).
5. Verify ruleset `10512119` contexts unchanged (six aggregates).
6. **Smoke verification** (same day):
   - Open a **docs-only** PR → expect SV wall p50 path &lt; 2 min on hosted.
   - Open a **web product** PR → MG run completes with visual/storybook only if paths demand.
   - Confirm `Company guards` + `check-vercel-function-size` on both events.
7. Enable **parity manifest ratchet** (fail closed on missing successors).
8. Update `AGENTS.md` pre-generation shard (positive rules); if prose changes ship, follow [`scripts/skill-evals/AB.md`](../../scripts/skill-evals/AB.md) blind A/B receipt when required.
9. Clear **`QUEUE_FREEZE`**; unpark / resume normal enroll.

**Rollback**

- Revert implementation PR (single revert commit) + re-run queue empty.
- Check out **`pre-jov-16231-cutover`** tag = **parent of cutover merge**, not cutover merge itself.
- Rollback does **not** relax ruleset names — only job inventories revert.
- Expected rollback freeze: **≤ 30 min** if revert PR is pre-tested on branch.

**Success criteria (48h)**

- SV **PR Ready wall** p50 ≤ 2.0 min (`completed_at − created_at`, attempt 1).
- MG: **documented exceptions** only for neon/build; all other fan-in jobs ≤ 2 min execution p50 **or** listed in matrix with Tim acceptance.
- SV failure rate ≤ 10% excluding known test reds on active feature branches.
- No `escaped-defect` CI misses filed.

---

## 7) Path from CI-as-gate → agent self-verification

Tim’s premise: **CI as the main quality gate eventually dies**; agents produce **signed verification receipts** at generation time, and hosted CI becomes a **thin backstop** (sampling, anti-tamper, combined-head safety) — not a full re-execution of every suite on every push. **Target horizon: “tomorrow,” not today.** This section is the **strategic north star**; [§6 Cutover runbook](#6-cutover-runbook) remains the **near-term one-time flip** to sub-2-minute required jobs.

### Phased relationship to JOV-16231

| Phase | When | CI role | Agent role |
| --- | --- | --- | --- |
| **Now → cutover** | Phase 2 implementation | Full required gate (slimmed inventories, ≤2 min p50/job) | `pnpm jovie preflight`, `pnpm preflight:changed`, optional local suites |
| **Post-cutover** | Weeks–months | Backstop + merge_group combined-head + post-merge full-gate parity | Mandatory **writer proof** + affected receipts on every agent PR; `done:check` before Done |
| **End state** | After receipts are trusted at scale | **Ratchet + audit only**: ruleset aggregates, secret scan, company guards, parity manifest, spot structural samples | **Pre-generation constraints** + **signed receipts** replace most redundant CI re-runs |

The **2 min p50 budget** applies to the **middle row** and shrinks the **third row**: as receipts cover more checks, corresponding jobs leave the required fan-in (never without [full-gate parity](#5-full-gate-parity-definition-and-ratchets) and, when moving off pre-merge, **Tim approval** per [§2](#2-pre-merge-vs-post-merge-split)).

### Checks that move left (pre-generation, not Actions)

These are **positive rules** and **local/agent gates** — enforced before the first line ships and echoed in CI only as **spot audits**, not as the primary proof path.

| Check class | Moves to | Enforcement today / near-term |
| --- | --- | --- |
| Admission contract (what must pass where) | [`AGENTS.md`](../../AGENTS.md), [`docs/agents/ci-and-checks.md`](../agents/ci-and-checks.md) | Invariant tests + `agent-context:first-attempt-invariants` |
| Every-layer fixes, serverless bundle, DB/auth guards | `.claude/rules/*`, `scripts/invariants/*` | `pnpm invariants:check` on tighten / merge_group / schedules |
| Scope and hygiene | `pnpm jovie preflight`, `pnpm preflight:changed` | Pre-push publication gate |
| Claim → state proofs (auth, checkout, payments) | Feature maps ([`docs/testing/claim-checkout-feature-map.md`](../testing/claim-checkout-feature-map.md)); Poteto-style **action → resulting state** Playwright specs | Agent runs affected suites; receipt attached to PR |
| Taste / UI | `pnpm eyes:check` (advisory → required receipt over time) | PR body receipt |
| Done / activation | `pnpm done:check --pr N` | Linear closure; production controller |
| Merge wiring / size / fork policy | Unchanged **mechanical** GitHub rules | Ruleset `10512119`; not agent-honor-system |

**Explicitly stay in CI or post-merge** until receipts prove out: diff **secret scan**, **Company guards**, **Migration Guard** on schema paths, **check-vercel-function-size**, **merge_group** unit/structural combine proof, and **hermetic auth/checkout smoke** (see open decisions).

### Local and agent-run verification with signed receipts

**Goal:** A green PR carries **machine-readable proof** that the agent ran the right commands on the **exact head**, so CI only **verifies receipt presence, freshness, and hash consistency** — not re-run entire suites by default.

| Receipt | What it attests | Signed / bound to | Verifier | Storage / audit |
| --- | --- | --- | --- | --- |
| `Pre-flight receipt:` | Policy digest for the task (`pnpm jovie preflight`) | Task text + rules shard id | Agent; CI may spot-check | PR body; `preflight` CLI output |
| `preflight:changed` summary | Changed-path guards passed before push | `git` tree + base | Pre-push hook | Push log; optional PR comment |
| **Writer proof** | Complete evidence for the PR head (tests run, links, red-before-green) | `head.sha` | Auto-Ready / merge enroll readers | PR body markers; [`docs/PR_FLOW.md`](../PR_FLOW.md) |
| **Affected test log** | Vitest/Playwright commands + exit 0 on scoped suites | `head.sha` + lockfile proof | Agent attaches hash or CI re-runs **one** sampled shard | PR body fenced log or artifact |
| `Output-check:` / `eyes:check --pr-note` | User-facing artifact quality | Rendered artifact | `pnpm output:check` | PR body |
| `done:check` | Live activation matches claim | Deployed build + PR | Summer / closure automation | Linear + controller receipts |

**Signing model — align with [`docs/ci/fast-gate-pilot-spec.md`](../ci/fast-gate-pilot-spec.md):**

1. **Near-term:** `jovie-preflight-receipt/v1` JSON — `head`, `tree`, `base`, `checkSetDigest`, `lockfileDigest`, per-check `status` + `durationMs`; **SSH `ssh-ed25519` signature** (`ssh-keygen -Y sign -n jovie-preflight`) with checked-in `allowed_signers`; transport via PR marker `<!-- jovie-preflight-receipt/v1 ... -->` or check-run note (same family as `jovie-hold/v1`).
2. **Verification:** Fast gate / thin CI verifies signature, digest match, freshness (&lt;24h) — **evidence first**, skip authority only after audit graduation in pilot spec §3.
3. **Sampling audit:** Gem re-runs receipt check set in clean worktree (pilot §3) — mismatches kill trust; flakes feed quarantine ledger.
4. **Writer-proof hashes alone are insufficient** for security/auth/checkout tiers until (1–3) apply — see adversarial scenario in [Review verdicts](#review-verdicts-pr-30261-adversarial).

Until pilot lands, **`pnpm preflight:changed` + writer proof** remain mandatory; §7 does not weaken required CI.

**Who verifies:** The **agent** produces; **enrollment automation** and **merge queue** consume; **humans** audit on escape or `escaped-defect`. **Production controller** verifies `done:check` — CI never substitutes for activation proof.

### Mechanical enforcement: factory, queue, single writer

Hosted CI thins only if **landings are mechanically safe** without per-PR human review:

| Control | Role in self-verify world |
| --- | --- |
| **[#30246](https://github.com/JovieInc/Jovie/pull/30246) / [JOV-18432](https://linear.app/jovie/issue/JOV-18432)** — `max_entries_to_merge: 3`, **single-writer** native queue | One combined head at a time; receipts attach to **known PR heads**; reduces “parallel greens that break each other” — merge_group stays the **combination backstop** when agents skip redundant work. |
| **Zero-PR / factory lanes** — `scripts/ovie-factory/*`, lanes admission by claim key | Work arrives as **claimed issues**, not competing ad-hoc PR floods; caps WIP and makes **receipt-per-claim** auditable. |
| **Poteto-style verification** — real edge, **action → state** tables ([`claim-checkout-feature-map.md`](../testing/claim-checkout-feature-map.md)) | Agents must assert **resulting state**, not “clicked through UI”; maps become **pre-generation requirements** for touching auth/checkout/payments paths. |
| **Small PR discipline** — PR Size Guard, sibling PRs off `main` | Receipt surface area stays bounded; large changes cannot hide missing proof. |

### How CI shrinks to a thin backstop (without weakening critical paths)

```mermaid
flowchart TB
  subgraph left [Pre-generation]
    AG[AGENTS.md + invariants]
    PF[preflight + preflight:changed]
    RC[Signed receipts on PR head]
  end
  subgraph thin [Thin CI backstop]
    RS[Ruleset aggregates]
    SS[Secret scan + company guards]
    SP[Spot replay / sample shards]
    MG[merge_group combine proof]
  end
  subgraph deep [Post-merge depth]
    FM[Full-gate parity suites]
  end
  left --> RC
  RC --> thin
  thin --> MG
  MG --> deep
```

| Critical path | Weakens? | How proof is preserved when CI shrinks |
| --- | --- | --- |
| **Security** (secrets, deps, canon) | No | Secret scan + Company guards stay required; full depth on schedule; receipts cannot skip scan failures |
| **Payments / Stripe** | No | Hermetic webhook/unit proofs in agent receipt + **merge_group** payment-handler lanes; feature map asserts |
| **Login / session** | No | Proxy auth gate specs in agent receipt; MG smoke on auth paths |
| **Checkout** | No | Checkout journey map + existing E2E; MG keeps minimal hermetic smoke until receipts mature |

**Thin backstop inventory (end state target):** `PR Ready` = receipt validation job + classifier + **one** spot structural replay + merge_group unchanged until combination receipts exist. **Duration ratchet** fails if p50 regresses or if parity manifest shows a check with no successor.

Any check removed from pre-merge **before** end state still follows [§2](#2-pre-merge-vs-post-merge-split): **Tim approval** per row, full-gate parity, no guard weakening.

---

## Phase 2 implementation prerequisites

Phase 2 is **not** a single opaque YAML flip. The implementation PR must attach:

1. **Job-by-job migration matrix** — every `source-validation.yml` + `ci.yml` job → target event, runner, baseline p50/p90 from JSON, concrete change, owner.
2. **`merge-queue-parity.json` disposition** — per §1D option (a|b|c) for each twin; update `queue-parity.mjs` + topology tests in the same PR.
3. **`deterministic (components)`** signup/pending-artist/onboarding steps — stay, move, or replace with MG smoke + money-path gates.
4. **`ci-e2e-smoke` gap** — design **new `merge_group` hermetic smoke** if auth/checkout must block merge (today dispatch-only).
5. **Security Evidence** — full step list retained or §2-approved moves; no silent drop of `golden-path-lock` / `security-gate` / `dependency-review`.
6. **Quarantine ledger Phase 2** — 14-day cap + denylist implementation + deflake lane behavior.
7. **Receipt pilot crosswalk** — which checks [`fast-gate-pilot-spec.md`](../ci/fast-gate-pilot-spec.md) may skip after audit vs must stay in CI backstop.

---

## Review verdicts (PR #30261 adversarial)

**Reviewer:** Gemini adversarial ([#8204910114](https://github.com/JovieInc/Jovie/pull/30261#issuecomment-8204910114)). **This PR:** spec text only; **Phase 2** owns YAML/scripts.

| ID | Finding | Spec disposition |
| --- | --- | --- |
| **B1** | Queue-parity / `GAP_BASELINE` vs dropping SV twins | **Resolved:** [§1D](#d-queue-parity-gap_baseline-and-merge-queue-first-check) — (a\|b\|c) only; MG failure rate vs #30246 called out |
| **B2** | ≤2 min math (14→8 shards, neon, build, concurrency, SV Fast Gate, Security p50, fleet poll) | **Resolved:** removed invalid 14→8; [exceptions table](#jobs-with-baseline-p50--2-min-honest-exceptions-until-phase-2-proves-otherwise); concurrency + JOV-INV-043; metrics split job vs PR Ready wall; eight deterministic lanes |
| **B3** | Live topology (components Playwright, dispatch-only smoke, security steps, storybook/provenance deps) | **Resolved:** [§1B](#b-internal-jobs-that-must-pass-for-pr-ready--directional-inventories-phase-2-must-job-map) + [prerequisites](#phase-2-implementation-prerequisites) |
| **M1** | Baseline failure RCA | **Resolved:** [§4 RCA table](#baseline-failure-rca-20-run-sample-2026-12-30-json) |
| **M2** | Quarantine truth vs policy | **Resolved:** today vs Phase 2 target split in §4 |
| **M3** | Ratchet / manifest accuracy | **Resolved:** shipping-slo-baseline + separate PR Ready wall in §5 |
| **M4** | Runbook rollback tag / `QUEUE_FREEZE` | **Resolved:** [§6](#6-cutover-runbook) — tag **parent of cutover merge**, freeze var, AGENTS A/B note |
| **M5** | §7 vs `fast-gate-pilot-spec.md` | **Resolved:** [§7 signing](#local-and-agent-run-verification-with-signed-receipts) cites `jovie-preflight-receipt/v1` + audit |
| **Scenarios 1–5** | Auth regression, MG cascade, concurrency stampede, bad rollback tag, forged receipt | **Mitigations** in §1B/§1D/§3/§6/§7 + Tim decisions below |

**Still open:** Tim decisions in next section; Phase 2 migration matrix + parity file edits + smoke job YAML.

---

## Open decisions for Tim

1. **Approve post-merge moves** for visual PR review, PR a11y/Storybook, and MQ-parity twins (§2 + §1D option b/c).
2. **Hermetic MG smoke** — authorize new merge_group job design vs Golden Path / staging only.
3. **Merge_group wall clock** target (~5 min p50) vs main-only depth ([`money-path.md`](../ci/money-path.md)).
4. **`max_entries_to_merge: 3`** + MG **&lt;15% failure** gate readiness (#30246) before Phase 2 flip.
5. **AGENTS.md cutover text** (+ blind A/B if prose shard changes per AGENTS.md policy).
6. **Quarantine ledger** Phase 2 enforcement (14-day, denylist).
7. **§7 self-verify horizon** vs Phase 2 cutover timing (`fast-gate-pilot-spec.md` graduation).
8. **Honest &gt;2 min exceptions** — `neon-db`, `ci-build-layout`, storybook when path-selected (accept or fund post-merge promotion).

---

## Phase 2 (out of scope for this PR)

- Workflow YAML and script behavior changes implementing the target inventories.
- Editing `max_entries_to_merge` (owned by #30246).
- Paid runner experiments.

---

## References

- [`.github/BRANCH_PROTECTION.md`](../../.github/BRANCH_PROTECTION.md)
- [`docs/PR_FLOW.md`](../PR_FLOW.md)
- [`.github/MERGE_QUEUE.md`](../../.github/MERGE_QUEUE.md)
- [`docs/agents/ci-and-checks.md`](../agents/ci-and-checks.md)
- [`.github/workflows/source-validation.yml`](../../.github/workflows/source-validation.yml)
- [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)
- Baseline JSON: `/cursor/stores/bc-6a0b420c-7d14-594c-a8f3-8bc83881cd1e/internal/jov-16231-gha-baseline-2026-12-30.json`

**Pre-flight receipt:** `f81e4e73f5c2` · JovieInc/ci@70c9c9720df7