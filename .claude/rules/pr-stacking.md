---
paths: [".github/**", "scripts/*pr*", "docs/PR_FLOW.md"]
---

# PR Stacking & Size

> Part of the canonical [`docs/PR_FLOW.md`](../../docs/PR_FLOW.md). Default: small
> sibling PRs to `main`; dependent work uses a parent-branch stack; a mechanical sweep ships
> as one `big-pr` PR — **never** an uncontrolled N-deep base-on-base pile (that collapsed the queue
> on 2026-06-22, #11689).

Small, reviewable PRs that move through GitHub's native merge queue quickly.
Big PRs clog the queue, recursively rebase, and can't be reviewed for taste —
so we cap size and stack instead.

## Size cap (enforced — `.github/workflows/pr-size-guard.yml`)

- Max **1500 changed lines** and **75 files** per PR, excluding lockfiles,
  generated code, snapshots, and svg. Live values come from repo vars
  `PR_MAX_LINES` / `PR_MAX_FILES` (1500/75 as of 2026-07-08); the workflow's
  built-in fallback defaults remain 800/40.
- Over the cap → CI fails. **Split the work** (see below), or — only for an
  approved **mechanical codemod** (token sweep, rename, generated output) — add
  the **`big-pr`** label to bypass.

## Mechanical codemod sweeps = ONE `big-pr` PR (not N stacked micro-PRs)

A repo-wide mechanical sweep (token-drift / arbitrary-value reduction, a rename,
a generated-output refresh) ships as **one `big-pr`-labelled PR**, or at most a
few **sibling** PRs off `main` split by top-level domain. **Never** as a deep
base-on-base stack of one-PR-per-file/component.

Why: `ci.yml` only triggers on PRs to `main`/`integration/**`, so a stack of N
agent PRs based on each other runs *no* heavy CI on the PR itself. Native queue
landing still requires each child to be retargeted/rebased onto `main` after its
parent lands, then to run the **full** source and combined-head pipeline. A
63-deep token-drift stack = 63 sequential full-CI runs for one mechanical diff,
and any one slow/failing/conflicted member stalls the whole chain. (This
happened — June 2026, collapsed in #11689.) One `big-pr` PR = one CI run.

Agents generating drift/token sweeps: emit a single PR per sweep. Do not create
one stacked PR per component.

## Stack, don't pile

- **Dependent work** (B needs A) → a **stacked-PR sequence**:
  push each layer normally and open it against its immediate parent. After the
  parent lands, retarget the child to `main`, rebase it onto the new `origin/main`,
  and push with `--force-with-lease` before running fresh checks. Do not introduce
  a second landing transport.
- **Independent work** in the same area → **sibling PRs** off `main`. They land
  in parallel and don't trigger each other's rebases.
- **One PR = one logical change.** No drive-by refactors — pull them into their
  own PR, and stack it underneath if the feature depends on it.

## Grouped work is a stack by default

Work that belongs together, such as a set of marketing pages or schema → API →
UI, opens as one stack of up to four layers, all at once. Do not wait for a layer
to land before opening the next. A stack costs nothing extra in the limits:

- **Size:** the cap applies to each layer against its parent, so four layers can
  carry up to four times one PR.
- **Open PRs:** children are drafts, and drafts do not count toward the cap.
- **Your own open work:** the per-session, per-thread and per-agent limits count
  a stack once, by its root. When you are at your limit you can still add a layer
  to a stack you own, never start a new one.
- **Pictures:** each layer carries the pictures for its own state, compared with
  its parent.

## When stacking is "appropriate"

- A naturally layered change: schema → API → UI → tests.
- Any change that would otherwise blow the size cap.
- A refactor + the feature that uses it (refactor is the base PR).
- A codemod that's easier to review per-area (one PR per slice, siblings).

## How

Use **`pnpm pr:stack`** and **`pnpm pr:open --stack-on <parent-pr>`** (parent
branch as base, draft child, JOV-INV-020 body contract). Do not hand-roll
`gh pr create` for dependent layers.

**One GitHub stack (JOV-17568).** `--stack-on` links the layers as one GitHub
stack. GitHub then runs every required check on each layer as if it targeted
`main`, so all layers are tested at the same time instead of one landing apart.
The link happens before the body edit that starts the checks; if GitHub refuses
it, the layer still opens and is tested after its parent lands. Green layers enter
the merge queue together with the root and land as one commit each; see
[MERGE_QUEUE.md](../../.github/MERGE_QUEUE.md). A parked root or layer keeps its
link and stays out. Do not link by hand with `gh stack` or the GitHub UI, and do
not mark a child ready yourself.

```bash
# Layer 1 — root on main (ships by itself once green; add --park to hold it)
git switch -c feat/x-01 origin/main
git push -u origin feat/x-01
pnpm pr:open open --title "feat: layer 1"

# Layer 2 — run from the child branch with changes committed above the parent
pnpm pr:stack create --parent <layer-1-pr> --title "feat: layer 2"
# equivalent manual path:
git switch -c feat/x-02 origin/<parent-branch>
git push -u origin feat/x-02
pnpm pr:open open --draft --stack-on <layer-1-pr> --title "feat: layer 2"
```

The first `--stack-on` writes the root's integrator (its author) and deadline
(seven days after it opened). Pass `--stack-integrator` and `--stack-deadline`
on the root only to choose others.

When a layer could not land with its root, the steps below apply. After the parent
merges, **`pnpm pr:stack unstack --child <pr>`** (or wait for
`Unstack Merged Parent`) retargets to `main`, rebases without parent commits, runs
`pnpm preflight:changed`, and only then may green enroll when **PR Ready** is green
on the new head.

Keep every dependent child draft and unenrolled while its immediate-parent base
is still open. Only mark the child ready after its parent has landed, the child
targets `main`, and the rebase and fresh checks below pass. Native autoenroll
owns queue mutation; do not add `merge-queue`.

Record every branch, PR number, immediate-parent base, and exact head SHA. When
the parent merges, keep both the old parent tip and the recorded child remote
tip for the rebase boundary and force-with-lease, then:

```bash
pnpm pr:stack restack \
  --branch feat/x-02 \
  --upstream RECORDED_PARENT_SHA \
  --lease RECORDED_CHILD_SHA
gh pr edit 123 --base main
pnpm preflight:changed
pnpm pr:open open --ready  # only after base is main and checks are fresh
```

`restack` runs `git rebase --update-refs --onto origin/main` and an exact
`--force-with-lease` push when `--lease` is set.

**Origin CLI:** Jovie ships on GitHub only (`gh` + `pnpm pr:*`). Do not use Origin
`pr`/`stack` as a writer path; it is not wired into Fleet, unstack, or green enroll.

The first equality is the pre-rebase remote-head proof; the explicit lease makes
the push fail closed if another writer moved the branch. Inspect the semantic
diff, wait for fresh source checks, then enroll. Keep the parent branch until the
child has converged. Land one layer at a time through GitHub's native merge
queue; never bypass it or create a second landing transport. See also
[`ci-branching.md`](ci-branching.md).
