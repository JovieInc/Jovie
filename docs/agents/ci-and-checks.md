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

## Agent PR first-attempt invariants

`scripts/agent-context/first-attempt-invariants.mjs` scans the first commit on `cursor/*` pull request branches against deterministic regexes for core invariants (pre-generation, every-layer fixes, task essentials). Run `pnpm agent-context:first-attempt`; it writes generated metrics JSON under `artifacts/metrics/` (not committed). CI runs the same scan as an optional, non-blocking step on the risk classifier job (`|| true` on the step) so merge queue throughput is unaffected while metrics accrue.

Company canon: JovieInc/ci canon/COMPANY.md.
