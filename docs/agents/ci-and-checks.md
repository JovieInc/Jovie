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

## Main-push secret scan proof

A main push without exact merge-queue proof must scan its own `push.before..github.sha`, even if a later push advances `main` before the job starts. A skipped job is not scanner evidence: confirm exact queue proof or check that both scanners ran on the pushed range. PR and merge-group scans still enforce their live-ref rules.

## Merge queue throughput guards

- **Stall budget (JOV-INV-049):** Non-empty native merge queue on `main` must see a merge within **60 minutes**. `Merge Queue Stall Guard`, `automation-liveness` (`github:jovie:merge-queue-progress`), and lanes `throughput-queue-no-merge` share the same budget (`canon/automation-registry.jsonl`).
- **Fleet runner yield (JOV-17135):** While `merge_group` runs are queued or in progress, non-required workflows in `.github/fleet-merge-queue-yield.json` defer via `.github/actions/merge-queue-runner-yield`. Kill switch: repository variable `FLEET_YIELD_TO_MERGE_QUEUE=false`. Required checks and Merge Queue Green Enroll are never deferred.

## Agent PR first-attempt invariants

`scripts/agent-context/first-attempt-invariants.mjs` scans the first commit on `cursor/*` pull request branches against deterministic regexes for core invariants (pre-generation, every-layer fixes, task essentials). Run `pnpm agent-context:first-attempt`; it writes generated metrics JSON under `artifacts/metrics/` (not committed). CI runs the same scan as an optional, non-blocking step on the risk classifier job (`|| true` on the step) so merge queue throughput is unaffected while metrics accrue.

Company canon: JovieInc/ci canon/COMPANY.md.
