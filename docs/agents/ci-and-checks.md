## Finish line

Done means the outcome works live: `pnpm done:check --pr N`.

1. First write the done-check (what a user sees when it works) and reproduce
   the problem.
2. Prove it with the real runner; executable changes get a regression test.
   For UI: app or `gh run download -n pr-visual-review-<pr>-<sha>`; fix jank.
   Ship per [INV→code](../../docs/design-system/INVARIANTS_TO_CODE.md). Doc evals aren't proof.
3. Ship it yourself: `pr:open` opts new PRs into auto-ready; nobody reviews,
   green merges. `--park` only real WIP. Your PR's red CI is yours.
4. Work the given task, not receipts, freshness markers or self-checks.
5. Report before/after, exact checks and gaps. Don't infer source, CI, queue,
   deploy or runtime from each other.
6. CI memory/timeouts: web tests typecheck heap exhaustion must exit **75** with
   `WEB_TEST_TYPECHECK_OOM` (`scripts/invariants/web-test-typecheck-oom.mjs`);
   `WEB_TEST_TYPECHECK_HEAP_MB` stays **8192** with serialized typecheck lanes
   unless overlap fits the budget (`scripts/invariants/ci-test-topology.mjs` +
   `scripts/ci-test-topology-guard.mjs`); Vitest uses
   `scripts/ci-vitest-max-workers.mjs` not raw `nproc`; SIGTERM/exit 143 is
   infrastructure (JOV-17043).

## Web unit fork budget (pre-generation, JOV-INV-049)

Use `scripts/lib/ci-vitest-heap.mjs` for both merge-group and Source Validation guard-unit forks. Budget old space plus 512 MiB per fork and reserve up to 4 GiB for the coordinator and OS. On 16 GiB, keep four 2048 MiB forks, not one 3072 MiB heap per CPU.

Before changing a heavy suite, run `CI=true node scripts/vitest-heap-growth-audit.mjs <web-test-filter>` before and after with identical filters. It measures post-GC heap change from beforeAll to afterAll, including lazy imports, not peak RSS or proof of a leak. Mock unused dependencies and reuse stable module graphs; reset only for import-time state. Run `node --test scripts/lib/ci-vitest-heap.test.mjs`.

## Main-push secret scan proof

A main push without exact merge-queue proof must scan its own `push.before..github.sha`, even if a later push advances `main` before the job starts. A skipped job is not scanner evidence: confirm exact queue proof or check that both scanners ran on the pushed range. PR and merge-group scans still enforce their live-ref rules.

## E2E full browser matrix topology (pre-generation)

When editing `.github/workflows/e2e-full-matrix.yml` or Playwright CI retry behavior:

- **Triggers:** `repository_dispatch` (`clock_e2e_full_matrix`) and `workflow_dispatch` only — never `push`, `pull_request`, or `merge_group`. Critical-path E2E stays on merge-queue lanes in `ci.yml` (standalone smoke / layout guard).
- **Shard budget:** constants live in `scripts/lib/e2e-matrix-topology.mjs` (shard count, per-step timeouts, matrix retry cap). Do not raise job `timeout-minutes`, Playwright `--global-timeout`, or heap limits to mask overload — add shards or cut retries instead.
- **Neon:** one provision job per browser reuses migrate+seed; matrix shards download the connection artifact. Guardrail: `scripts/invariants/e2e-matrix-topology.mjs` (also exercised from `scripts/ci-workflow-topology.test.mjs`).
- **Retries:** `E2E_FULL_MATRIX=1` uses `E2E_FULL_MATRIX_CI_RETRIES` (1), not the quarantine ledger’s default 2.

## Merge queue throughput guards

- **Main writer (JOV-18432):** `Main Merge Queue Writer Guard` runs on every `main`
  push (advisory, not a `PR Ready` context). It fails when `github.actor` is not
  `github-merge-queue[bot]` and exact merge-group provenance is missing. Promote
  to a required check only under the existing gate-ladder promotion bar.
- **Stall budget (JOV-INV-051):** Non-empty native merge queue on `main` must see a merge within **60 minutes**. `Merge Queue Stall Guard`, `automation-liveness` (`github:jovie:merge-queue-progress`), and lanes `throughput-queue-no-merge` share the same budget (`canon/automation-registry.jsonl`).
- **Fleet runner yield (JOV-17135):** While `merge_group` runs are queued or in progress, non-required workflows in `.github/fleet-merge-queue-yield.json` defer via `.github/actions/merge-queue-runner-yield`. Kill switch: repository variable `FLEET_YIELD_TO_MERGE_QUEUE=false`. Required checks and Merge Queue Green Enroll are never deferred.

## Agent PR first-attempt invariants

`scripts/agent-context/first-attempt-invariants.mjs` scans the first commit on `cursor/*` pull request branches against deterministic regexes for core invariants (pre-generation, every-layer fixes, task essentials). Run `pnpm agent-context:first-attempt`; it writes generated metrics JSON under `artifacts/metrics/` (not committed). CI runs the same scan as an optional, non-blocking step on the risk classifier job (`|| true` on the step) so merge queue throughput is unaffected while metrics accrue.

## Agent PR cross-family review (JOV-18433)

`scripts/agent-pr-review-gate.mjs` checks agent PR bodies for `Builder-model:` / `Builder-family:`, logs cross-family reviewer selection, and records missing metadata. `pnpm agent-pr-review:gate` runs locally; CI runs it as an advisory step on the control-contracts lane (`RUN_MODE=report`, `continue-on-error: true`). Review stays non-blocking; see [REVIEW_BAR.md](../REVIEW_BAR.md#agent-prs-jov-18433).

Company canon: JovieInc/ci canon/COMPANY.md.
