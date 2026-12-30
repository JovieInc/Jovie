# Merge queue intake (PR-less agent surface)

JOV-18432. Agents and swarm workers **do not** create, edit, merge, or enqueue GitHub pull requests. They push a branch (or land a patch on a branch) and submit **metadata** to the queue intake. The **single merge-queue writer** owns everything after that: publication, required checks, merge-group CI, and landing on `main`.

## Submit

1. Run `pnpm preflight:changed` on the branch.
2. Push the branch to `origin`.
3. Check out that branch locally.
4. Submit intake JSON:

```bash
MERGE_QUEUE_INTAKE_JSON='{
  "branch": "cursor/jov-18432-merge-queue-writer-a2c3",
  "metadata": {
    "linearIssueId": "JOV-18432",
    "builderModel": "grok-4.7",
    "risk": "medium"
  },
  "title": "optional PR title",
  "body": "optional body; defaults include Refs and changelog marker"
}' pnpm merge-queue:intake
```

The CLI prints a JSON receipt. Today's default backend is `github-pr-merge-queue`: it opens the GitHub PR, then disables squash auto-merge so an agent PR stays out of `main` until a cross-family exact-head APPROVE. **Agents never call that backend directly.**

## Do not use from agent lanes

- `pnpm pr:open`, `gh pr create/edit/merge`, GitHub `ManagePullRequest`, or hand-rolled REST/GraphQL PR writes.
- Direct push or merge to `main` (ruleset + merge-queue writer guard).

Coordinators may still use forge tools only when operating the intake backend itself, not from routine product lanes.

## Switch to a direct-to-main writer (not built here)

Replace the backend implementation only when **all** of the following are true (also tracked on [JOV-18432](https://linear.app/jovie/issue/JOV-18432)):

1. **Merge-group failure rate** stays below **15%** of `merge_group` workflow runs for **7 consecutive days** (measured on `JovieInc/Jovie` `main`).
2. **Batch bisect** has ejected only the failing PR on at least one **real** failed merge group (not fixture-only).
3. **[JOV-18433](https://linear.app/jovie/issue/JOV-18433)** cross-family merge-gate review is live.

Until then, `scripts/lib/merge-queue-intake.mjs` keeps `createGithubPrMergeQueueBackend`. A future `createDirectMainWriterBackend` must implement the same `MergeQueueWriterBackend` type so agent call sites stay unchanged.

## Related

- Ruleset lock: `.github/rulesets/branch-protection.yml` (`max_entries_to_merge: 3`).
- Advisory main push guard: `.github/workflows/main-merge-queue-writer-guard.yml`.
- Bisect planner: `scripts/merge-group-batch-bisect.mjs`.