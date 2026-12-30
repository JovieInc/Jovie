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

1. **`PR Ready` = bounded fan-in** — no job on the required path may exceed **2.0 min p50** (hosted) after cutover; critical path is `max(job p50)`, not sum, but fan-in parallelism is capped by matrix size and org concurrency.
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

### B. Internal jobs that must pass for `PR Ready` — **target** inventories

**Source PR (`source-validation.yml`) — target fan-in after cutover**

| Lane | Target jobs | p50 budget |
| --- | --- | ---: |
| Base resolver | `Resolve source validation base` | ≤ 0.5 min |
| Fast deterministic | Single **SV Fast Gate** job: path selection, `ci-fast` *minimal* slice (types + biome + incident contract + diff secret scan + golden-path lock), migration/fork/size *signals* consumed from sibling required contexts | ≤ 1.8 min |
| Affected proof | **2** unit shards max (guard-unit + contracts) OR 1 shard when diff scope &lt; threshold; **no** mq-parity `remaining-*` / `typecheck-*` twins on PR | ≤ 1.8 min each |
| Security | Diff secret scan + dependency parity evidence (no full CodeQL on PR) | ≤ 1.0 min |
| Coverage | Exact-head coverage **receipt only** when web/product paths; else skip | ≤ 1.2 min |
| Visual / Storybook / a11y | **Removed from PR Ready fan-in** → post-merge + path-gated merge_group | — |
| Fleet evidence | Keep deferral wait inside `ready` (existing); budget ≤ 0.3 min amortized | — |

**Merge group (`ci.yml` → `ci-merge-group-ready`) — target fan-in**

| Lane | Keep required? | p50 budget |
| --- | --- | ---: |
| Admission + supersede + secret scan + golden-path lock | Yes | ≤ 1.5 min each |
| `ci-fast` structural + typecheck | Yes; expand JOV-13081 skip when tree matches | ≤ 2.0 min per shard (more shards, smaller) |
| Unit Tests 14 → **8** shards with tighter scope | Yes | ≤ 2.0 min |
| `neon-db` / drizzle | Path-gated | ≤ 2.0 min when run |
| `ci-build-layout` / ovie build+typecheck | Path + product lane | ≤ 2.0 min |
| Storybook Surface Matrix | Path-gated only (unchanged trigger, **not** in PR SV) | ≤ 2.0 min when run |
| Visual snapshot compare / marketing | Path-gated (unchanged) | ≤ 2.0 min when run |
| Lighthouse *PR* lanes | **Out** of required MG fan-in | post-merge |
| E2E smoke / admin / full e2e | **Out** of required MG fan-in unless risk classifier = critical path | see post-merge table |
| iOS/macOS hosted | **Out** of MG required; `ci-apple-post-queue` on main | existing |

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
| MQ parity unit shards (`remaining-*`, `typecheck-*`, ovie twins) on Source Validation | PR `unit` matrix | **Merge_group only** (+ JOV-13081 skip when same tree) | PR head may differ from combined head; **mitigated** by MG unit shards + historical 92/103 merge sample | **Required** |
| Rendered UI / `pr-visual-review` | PR `visual` → PR Ready | **Post-merge** on main + optional MG path gate for marketing/homepage | UI regressions merge before pixel proof; **mitigated** by path-gated MG visual jobs + nightly Storybook | **Required** |
| PR axe / Storybook manual a11y on SV | PR `a11y` | **Post-merge** + MG Storybook when `run_storybook_a11y` | A11y regressions on rarely-touched routes; **mitigated** by MG storybook + scheduled matrix | **Required** |
| Exact-head coverage full build | PR coverage lane | **Receipt + MG `ci-exact-head-coverage`** | Coverage holes on PR-only paths; MG combined head still runs shards | **Required** |
| Full 8× guard-unit + 8× source-contracts on every PR | PR matrix | **≤2 affected shards** + full matrix on MG | Missed shard-specific flake on PR; MG catches before land | **Required** |
| Lighthouse PR lanes (dashboard/onboarding/admin/chat) | MG / optional PR | **Main push advisory** only (JOV-17045 pattern) | Perf regressions ship; production controller + canary | **Required** |
| E2E smoke / admin / migrate / broad e2e | MG fan-in today for some | **Risk-classifier critical only** on MG; full matrix scheduled | Checkout/login break could ship; **cannot** drop smoke on auth/payments paths — keep **hermetic smoke** on MG for `apps/web` auth/checkout paths | **Required** — *exception: retain minimal smoke* |
| Database Certification (Neon isolated) | MG when DB paths | Stay MG; **not** on slim SV | DB breakage on combined head | Note only |
| CodeQL / full security scan | Post-merge nightly | Unchanged | Vuln window until nightly | Already post-merge |
| iOS simulator UI / TestFlight depth | Main / manual | Unchanged | Mobile-only regressions | Already post-merge |
| `ci-duration-ratchet` / Shipping SLO | Scheduled | Unchanged | Observability only | Note only |
| Fleet merge-queue yield workflows | Async | Unchanged | Throughput | Note only |

---

## 3) Per-job time budgets and engineering levers (p50 ≤ 2.0 min)

**Global levers (all required jobs)**

| Lever | Implementation owner | Notes |
| --- | --- | --- |
| Superseded-run cancel | `source-validation.yml` `cancel-superseded` | Already advisory; extend to **required workflow concurrency** cancel on synchronize where safe |
| Path filters / affected scope | `ci-path-changes`, `scripts/ci-fast-lanes.mjs`, `run-affected-tests.mjs` | JOV-16231 work already landing (control-contracts peel, Aff tip-pack, concurrency 6) |
| Turbo + R2 cache RO on PR | `CF_TURBO_*` env | No signing key on PR (JOV-17604) |
| Shard count ↑, work per shard ↓ | Unit + ci-fast remaining | Target: double shards where p50 &gt; 2 min until p50 ≤ 2 |
| Test pruning | `run-affected-tests.mjs`, hygiene scope | Full tree only on `merge_group` / main ([`test-hygiene-scope.mjs`](../../scripts/lib/test-hygiene-scope.mjs)) |
| Hosted runner class | `vars.RUNNER_SOURCE_VALIDATION`, `MERGE_GATE_POOL` | **No new spend** — tune labels only |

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

Merge_group wall remains above 2 min by design (combined-head proof); **per required job** still targets ≤ 2 min p50 via sharding.

---

## 4) Source Validation flakes — root cause and quarantine policy

### Observed failure mode (Dec 2025–Dec 2026 window)

1. **Controller-hop / metadata re-runs** — `pull_request` types include `edited` and label events; GitHub re-executes the workflow ([`source-validation.yml`](../../.github/workflows/source-validation.yml) header). Verdict reuse (`source-base` metadata) reduces work but does not eliminate matrix fan-out when reuse misses.
2. **PR Ready critical path = slowest unit shard** — `remaining-*` parity twins dominate p50 (**5+ min**). Any shard failure fails the aggregate; recent failures hit multiple unit/contract shards together (likely real test failures, not infra).
3. **Checkout / tip-pack races** — Aff guard-unit and typecheck parity historically lost minutes to promisor fetch / unshallow (CI-104/108; JOV-16231 fixes in flight).
4. **Fleet evidence deferral** — First attempt may wait on `fleet-rules-evidence.yml` (documented; not a flake, wall-clock cost).
5. **Quarantine misuse risk** — `quarantine-ledger.mjs` affects unit retries; expanding quarantine to silence reds violates hard constraints.

### Quarantine policy (target)

| Rule | Detail |
| --- | --- |
| Entry | Flake confirmed: **same test**, **≥3 failures / 7 days**, **zero failures on re-run without code change**, owner files Linear `ci-flake` issue |
| Ledger | `.github/scripts/quarantine-ledger.mjs` entry with **expiry date ≤ 14 days** and issue link |
| CI behavior | Quarantined tests **skipped in required PR shards** but **run (unquarantined) on merge_group** until removed |
| Exit | Fix merged or quarantine expires → test re-enters required path; ratchet test fails if quarantine &gt; 14 days |
| Forbidden | No quarantine for security, payments, auth, or checkout specs |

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
3. **Duration ratchet** — `.github/workflows/ci-duration-ratchet.yml` publishes p50/p90 per required job; **regression &gt; 10% vs 7-day median** opens `ci-slo` issue (existing Shipping SLO loop).
4. **Merge queue contract** — `ci-fast-merge-queue-compatibility.test.mjs` + `merge-group-token-budget.test.mjs` stay mandatory on every CI change PR.

---

## 6) Cutover runbook

** Preconditions**

- [ ] #30246 merged: `max_entries_to_merge: 3`, single-writer queue live.
- [ ] Implementation PR green on own head (workflows + scripts + invariant fixtures).
- [ ] Tim sign-off on [post-merge table](#2-pre-merge-vs-post-merge-split) rows marked **Required**.

** Steps (one maintenance window — expected freeze **≤ 45 min** queue pause)**

1. Announce in `#eng`: hard CI topology flip; pause new enrollments (park open PRs optional, not required if queue drains first).
2. Let native merge queue empty (stall guard watches 60 min — [JOV-INV-051](https://linear.app/jovie/issue/JOV-INV-051)).
3. Merge implementation PR via queue (dogfood new topology on self).
4. Verify ruleset `10512119` contexts unchanged (six aggregates).
5. **Smoke verification** (same day):
   - Open a **docs-only** PR → expect SV wall p50 path &lt; 2 min on hosted.
   - Open a **web product** PR → MG run completes with visual/storybook only if paths demand.
   - Confirm `Company guards` + `check-vercel-function-size` on both events.
6. Enable **parity manifest ratchet** (fail closed on missing successors).
7. Update `AGENTS.md` pre-generation shard: “Required checks = …” (positive rules).
8. Unpark / resume normal enroll.

**Rollback**

- Revert implementation PR (single revert commit) + re-run queue empty.
- Restore previous workflow YAML from tag `pre-jov-16231-cutover` (create tag at step 3 merge commit).
- Rollback does **not** relax ruleset names — only job inventories revert.
- Expected rollback freeze: **≤ 30 min** if revert PR is pre-tested on branch.

**Success criteria (48h)**

- SV PR wall p50 ≤ 2.0 min (measured like baseline).
- MG per-job p50 ≤ 2.0 min for each job in `ci-merge-group-ready` fan-in.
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

**Signing model (evolutionary):**

1. **Now:** Receipts are **structured prose + deterministic hashes** in the PR body (e.g. `sha256:…` of normalized log tail); tampering fails **writer-proof** completeness checks.
2. **Next:** Optional **GitHub-attested artifact** on the PR head (Actions workflow_dispatch or trusted runner) that **replays** the agent’s command list and compares exit codes — still cheap (&lt;2 min).
3. **Later:** Bind receipts to **agent session id** (`AGENT_SESSION_ID`) and thread code in Fleet ledger for audit; CI checks session ↔ PR ownership.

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

## Open decisions for Tim

1. **Approve post-merge moves** for visual PR review, PR a11y/Storybook, and MQ-parity twins off Source Validation (see table).
2. **E2E smoke scope** on merge_group: confirm minimal hermetic auth/checkout smoke stays required vs fully post-merge.
3. **Merge_group wall clock** target (~5 min p50) vs pushing more work to main-only (higher land risk).
4. **Ruleset queue `max_entries_to_merge: 3`** — confirm operational readiness with support before CI flip (dependency #30246).
5. **AGENTS.md cutover text** — approve proposed positive invariant paragraph before implementation PR merges.
6. **Quarantine ledger** — approve stricter 14-day expiry enforcement in CI.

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