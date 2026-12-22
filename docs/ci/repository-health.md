# Repository health policy

Status: candidate checks in shadow. Baseline: exact `origin/main` `93fadfe7d3c9807dddb1ae58398035b58e07168b`, measured 2026-08-04. Checkout/history timings were captured at starting main `bc23f8e0724c3d48e73981759841b8fe9f74f753`; intervening main rebases changed 13,284 text bytes but no path count.

## Decision

Keep the monorepo. Retire the arbitrary 10,000-file failure through a compatibility phase: exact main is the visible grandfathered measurement, not a blocking number. Existing payload, generated-output, and snapshot gates remain blocking. Measured incremental file-growth and tighter binary-churn candidates ship in shadow first.

Commit `3ca7976f` / PR #14346 introduced 10,000 when the repository had 9,230 files. Its derivation was 770 files of headroom with re-evaluation at 9,500. That condition has been met: exact main has 10,014 regular files, or 9,945 under the old exclusions. Raising the same number would not improve health. Checkout and scan cost remain small; repeated binary screenshot history is the measured bloat, not file number 10,000.

## Exact-main audit receipt

### Tree, history, and concentration

| Measure | Result |
| --- | ---: |
| Indexed paths / regular files / symlinks | 10,067 / 10,014 / 53 |
| Regular / binary payload | 162.55 MiB / 75.77 MiB |
| Fresh worktree checkout / clean status / hygiene scan | 2.11s / 0.23s / 0.13s |
| Fresh checkout disk | 184.3 MiB |

The shared object store for all local refs/worktrees was 7.0 GiB (6.45 GiB packs, 539.46 MiB loose), so it is not exact-main size. The initial shallow exact-main reachable set was 230,445,053 bytes; all then-local refs reached 1,452,480,031 bytes. Deepening main to 2026-05-01 transferred 730.80 MiB, 37,356 objects, and 31,113 deltas: history weight is materially larger than the checkout.

| Area | Files | Bytes |
| --- | ---: | ---: |
| `apps/web` | 8,002 | 147,155,459 |
| `scripts` | 357 | 2,858,525 |
| `.agents` / `.claude` | 341 / 225 | 5,133,129 / 2,920,881 |
| `docs` / `.github` | 209 / 159 | 4,760,265 / 1,537,550 |
| `apps/ios` / `packages/ui` | 153 / 137 | 1,797,280 / 688,875 |

| Type | Files | Bytes |
| --- | ---: | ---: |
| `.ts` / `.tsx` | 4,860 / 2,868 | 27,054,784 / 13,720,182 |
| Markdown / MJS | 622 / 290 | 7,727,421 / 2,205,771 |
| PNG / JSON | 244 / 211 | 60,509,421 / 32,729,562 |

Tests account for 3,020 files / 24.47 MiB; fixtures 103 / 0.56 MiB; stories 140 / 0.33 MiB; snapshots 65 / 6.39 MiB; current visual catalog and public exports 95 / 41.30 MiB; generated design output 3 / 15 KiB; migration metadata 58 / 32.27 MiB. These are separate cost classes.

Largest current blobs are the 9.06 MiB pitch PDF, 4.04 MiB demo video, 1.2-2.1 MiB pitch/catalog images, 1.23 MiB lockfile, and 0.8-0.86 MiB migration snapshots. Hashing found 62 duplicate groups, 70 duplicate paths, and 15.52 MiB duplicated checkout payload. Most are intentional export/catalog pairs, logos, or fonts; Git stores identical blobs once. No path is deleted without consumer and replacement proof.

### Growth and churn

| Window | Regular files | Net files | Tree bytes | Net bytes |
| --- | ---: | ---: | ---: | ---: |
| 2026-08-04 | 10,014 | - | 170,445,756 | - |
| 30 days | 8,945 | +1,069 | 160,657,700 | +9,788,056 |
| 90 days | 6,504 | +3,510 | 89,659,970 | +80,785,786 |

Thirty-day growth: `apps/web` +641, tests +440, TypeScript +495, scripts +123, `.claude` +103, TSX +134. Ninety-day growth: `apps/web` +2,487, tests +1,321, TypeScript +1,856, TSX +551, scripts +323, MJS +252. This is chiefly product/test growth, not leaked build directories.

The 30/90-day windows contained 1,045/2,928 squash commits, 8,491/24,061 touches, 3,903/7,015 unique paths, 572,215/1,557,791 additions, and 129,222/256,198 deletions. Per-commit net regular-file p99 was +12/+16; 90-day `apps/web` p99 +12 and `scripts` +4.

New reachable blobs cost 293.71 MiB on disk over 30 days and 985.26 MiB over 90 days, while the current tree grew 9.33 MiB and 77.04 MiB. Screenshot paths accumulated 125-144 versions; automated commits added 30-41 MiB each. Binary-file count p99 was 20 and max 98; new-blob disk p99 was 9.52 MiB and max 41.39 MiB.

### Dependency, build, and organizational cost

The workspace has 11 Turbo packages (12 `pnpm list` entries including root), three internal dependency edges, and 8,313 typecheck inputs; `apps/web` owns 8,002. Only 4.0% of 30-day and 6.1% of 90-day commits touched multiple workspaces. This compact graph has one dominant app, not evidence that more repositories reduce burden.

- Warm/local-store install: 18.6s; `node_modules` 3.6 GiB. Setup then hit the pre-existing fail-closed `lsof` retention check.
- Cache-cold web typecheck: 42.70s.
- Unsharded web `test:fast`: 2,336 files, 18,379 tests, green in 14m27s; CI uses ten shards.
- Knip: 7.90s and one proven obsolete dependency, `flag-icons`; removal saves 552 installed files / 5.5 MiB. Two owned SVGs already serve the live flags.

File count, checkout/history size, dependency/build complexity, and organizational coupling are reported and governed separately.

## Automated policy and rollout

### Blocking at launch

| Existing rule | Limit |
| --- | ---: |
| Single changed file / binary | 10 MiB / 10 MiB |
| Changed payload / binaries | 60 MiB / 120 files and 60 MiB |
| Tracked regular / binary payload | 198 MiB / 96 MiB |
| Canonical visual baselines | 100 files / 12 MiB |
| Forbidden tracked outputs | Zero new violations |
| New repository-root entries | Only names in `scripts/repo-root-allowlist.json` |
| Orphan review images | Zero images under `docs/screenshots/` or `docs/pen-stills/` that nothing outside their folder references |

The 10,000-file failure is retired, not raised. `scripts/repo-health-baseline.json` records the 10,014 exact-main total, 9,945 old compatibility count, and legacy findings by rule/area. Receipts show the current total and delta. Existing PR-size, generated-placement, payload, binary, and visual gates still fail normally; there is no `continue-on-error`.

### Candidate rules: shadow first

| Candidate | Advisory threshold | Evidence |
| --- | ---: | --- |
| Net regular files per PR | +20 | 90-day p99 +16 plus 25% |
| `apps/web` / `scripts` | +15 / +5 | p99 +12 / +4 plus 25% |
| `.github` / other area | +3 / +5 | p99 +1 plus bounded headroom |
| Changed binaries | 24 files / 12 MiB | p99 20 / 9.52 MiB |

`scripts/repo-health-rollout.json` controls maturity. Changing the mode alone cannot promote it: evidence is schema-checked, and approval must name the exact target mode.

| Mode | Behavior | Required evidence |
| --- | --- | --- |
| `shadow` (ships first) | Candidate findings are advisory; existing gates block | Typed legacy baseline and retained receipts |
| `delta-blocking` | Only current-diff findings or growth above a rule baseline block | 14 days, 20 shadow runs, 20 representative real PRs, false positives at most 5%, p95 at most 1s, ownership at least 95%, GitHub approver + Linear issue + date |
| `full-blocking` | All findings for the promoted rule block | 14 days and 20 delta runs, zero legacy findings for that rule, false positives at most 2%, explicit approval |

If a rule discovers 800 legacy findings, its typed baseline stores rule, area, count, owner, and disposition. Shadow prints/uploads 800 without failing. Delta keeps 800 visible and blocks finding 801 or a current-diff violation. Full mode cannot pass validation until the approved legacy count is zero. Unit tests lock this behavior.

Each source PR retains `repo-health-receipt.json` for 90 days with runtime, mode/evidence, limits, baseline, total and old-compatibility counts, bytes, binaries, visual baselines, area growth, exceptions, advisories, and failures. The evidence file starts at zero; representative feature, test, docs, dependency, and binary-heavy receipts must be reviewed before promotion.

### Release-updates compatibility proof

The untouched `codex/unified-release-updates` worktree has 12 staged files: five modifications and seven source/test additions. Its historical guard failed only with `10007 tracked regular files exceed the 10000-file repository budget`. This compatibility guard passes the same index: 12 changed files, 0.26 MiB, net +7, 10,013 total regular files, 163.00 MiB tracked, 76.32 MiB binary, and no candidate finding. This removes that obsolete blocker only; it does not prove product tests, review, merge, or deployment.

### Placement, baselines, and exceptions

Generated/build/test output remains forbidden under `node_modules`, `.next`, `.turbo`, cache, coverage, Playwright, build, temp, runtime, and local-agent paths. Track generated output only when a named runtime or audit consumes the stable path; it still counts in receipts and budgets.

Baselines are shrink-only by default. CI compares them with the PR base. Every measurement edit requires a new SHA and revision; an increase or new nonzero legacy rule additionally requires a GitHub approver, Linear issue, date, reason, and measurements in `changeApproval`.

Exceptions in `scripts/repo-hygiene-exceptions.json` require one exact branch, scoped path prefixes, GitHub owner, Linear issue, measured reason, bounded keys, and at most 30 days. Expired exceptions fail. Shadow validates but never applies exceptions, so they cannot hide advisory signal.

## Hard decision rules

### Keep the monorepo

Keep it unless one extraction candidate satisfies every split rule below for two consecutive 30-day receipts. File count alone is never a split signal. Prefer a typed in-repo package boundary first.

### Raise a budget

Approved raise (JOV-6635, measured 2026-09-27): `maxTrackedBytes` 180 → 198 MiB
(+10%, the per-raise cap). Exact `origin/main` measured 178.14 MiB of tracked
regular files — 99.0% of the prior budget, over the ≥90% qualifying threshold —
leaving ~1.9 MiB of headroom that blocked any PR adding tracked bytes. Fresh
measurements (`git ls-tree -r -l` blob sums on `origin/main`): tree payload
158,180,819 B 90 days ago → 187,760,331 B 30 days ago → 184,001,777 B now
(+25.8 MB / 90d; the 30-day figure exceeds today because a recent binary purge
shrunk the tree); tracked regular files 8,627 → 10,988 → 13,299; 11 distinct
contributors over 90 days. `pnpm knip` reports only three small unused
dependency entries (no tracked-byte savings); the prior hash audit's 15.52 MiB
of duplicates are intentional export/catalog pairs, logos, and fonts; the
largest blobs (9.06 MiB pitch PDF, 4.04 MiB demo video, catalog PNGs, ~32 MiB
migration metadata) have live consumers. No safe removal approaches the scale
of the shortfall, so the budget, test, and this rationale change together.

Approved raise (measured 2026-10-10, visual-baseline auto-refresh PR #21189):
`maxSnapshotFiles` 100 → 110 (+10%, the per-raise cap). Exact `origin/main`
measured 100 canonical baselines in `apps/web/tests/e2e/__snapshots__/` — 100%
of the prior budget — so the admin-surface coverage added by the JOV-4326
consolidation (`admin-surface-manifest.ts` grew to 24 desktop + 10 mobile
slugs) could not land its generated baselines. The refresh also surfaced 10
orphaned baselines whose slugs no longer exist in the manifest
(`admin-algorithm-health-*`, `admin-overview-*`, `admin-growth-outreach-{all,dm,email,review}-desktop`,
`admin-growth-leads-mobile`, `admin-people-waitlist-mobile`); no spec
references them, so they were pruned in the same change. Resulting tree: 106
files (~8.7 MiB of the unchanged 12 MiB `maxSnapshotBytes` budget). The +10%
raise restores a small headroom so ordinary new coverage does not trip the
guard on every landing.

Approved raise (measured 2026-10-21, visual-baseline auto-refresh PR #22501):
`maxSnapshotFiles` 110 → 121 (+10%, the per-raise cap). Exact `origin/main`
measured 110 canonical baselines — 100% of the prior budget — so the Admin
Home pair required by `admin-surface-manifest.ts` (`admin-home-desktop.png`,
`admin-home-mobile.png`) could not land. Since the 2026-10-10 raise the tree
gained the four onboarding security-check baselines and
`modal-signin-tablet.png`, and lost `homepage-mobile.png` (net +4, filling
the previous headroom). A hash audit found three identical groups
(`admin-growth-desktop` / `admin-growth-campaigns-desktop` /
`admin-growth-ingest-desktop`, `pricing-dark` / `pricing-light`, and
`signin-dark` / `signup-dark`); each filename is still requested by a live
`toHaveScreenshot`, so deleting one would drop a route or theme tripwire.
The four wide public-profile baselines are the desktop-surface
comparisons and the visual-QA coverage
entry for that surface. No unreferenced file remained. Resulting tree: 112
files (~8.2 MiB of the unchanged 12 MiB `maxSnapshotBytes` budget).

Approved raise (measured 2026-11-15, visual-baseline auto-refresh PR #25751):
`maxSnapshotFiles` 121 → 133 (+10%, the per-raise cap). Exact `origin/main`
measured 119 canonical baselines — 98.3% of the prior budget — leaving 2
slots. `storybook-chat-history-switcher.spec.ts` requests 14 new pngs (closed,
open, searching, no-matches, empty, unread, and after-close, each in light and
dark), so this refresh cannot land inside 121. Counts on `origin/main`: 100
files on 2026-08-17, 106 on 2026-10-16, 119 on 2026-11-15 (8,524,351 bytes of
the unchanged 12 MiB byte budget). 29 commits and 2 contributors touched that
tree in those 90 days. A consumer audit against `ADMIN_RENDER_SURFACES` and
`ADMIN_MOBILE_SNAPSHOT_SURFACES` found five unreferenced admin pngs
(`admin-needs-you-desktop`, `admin-needs-you-mobile`, `admin-growth-mobile`,
`admin-ops-mobile`, `admin-product-mobile`); no spec requests those names, so
they are pruned here. Every remaining file, including the 14 new switcher
baselines, is named by a live `toHaveScreenshot`. Resulting tree: 128 files.
The publisher refuses a refresh whose canonical directory would exceed this cap.

Approved raise (measured 2026-11-28, JOV-12411 desktop alignment pass):
`maxSnapshotFiles` 133 → 146 (+10%, the per-raise cap). Exact `origin/main`
measured 129 canonical baselines — 97.0% of the prior budget — leaving 4
slots. `desktop-app-screens.spec.ts` requests 12 new pngs (chat, releases,
audience, library, tasks and settings, each at 1512 and 1440, signed in as
the code-created creator persona), so the refresh cannot land inside 133.
Every file in the tree, including the 12 new baselines, is named by a live
`toHaveScreenshot`. Resulting tree: 141 files, about 0.3 MiB added to the
unchanged 12 MiB byte budget.

All must hold: exact-main is at least 90% of an absolute byte budget or two ordinary changes exceed a p99 delta; 30/90-day tree/new-blob, contributor, checkout, and CI measurements are included; Knip, hashes, generated paths, and owners prove no safe removal; increase is at most p99 +25% for deltas or 10% for payloads; tests and rationale change together. Larger changes require a separate decision and Linear issue. A number-only change fails review and never promotes rollout mode.

### Prune or archive

Delete only after an owner, consumer/import search, replacement proof, history, and focused tests show obsolescence. Knip is evidence, not sole authorization. Remove generated output only when regeneration/retrieval and retention are tested. Never delete user work for a budget. History rewriting or LFS migration requires explicit approval, coordinated clone/worktree migration, and at least 25% measured reachable-history savings.

Pruned under this rule (JOV-6671): historical `apps/web/drizzle/migrations/meta/*_snapshot.json` files. Each snapshot is a ~1 MiB full-schema copy; the directory grew to 83 files / ~54 MiB, the single largest tracked cost class, and pushed main to ~99% of the tracked-bytes budget. `drizzle-kit generate` reads only the newest snapshot as its diff base and `drizzle-kit check`/`up` only validate the snapshots that remain; the runtime migrator reads `_journal.json` + `*.sql` and never touches snapshots. Ship now: retain only the newest snapshot (deleted 0000–0116, kept `0117_snapshot.json`), recover ~52.7 MiB, and cap retention at 8 snapshots — enforced by `scripts/repo-hygiene-guard.test.mjs`, which tells the crossing PR to `git rm` the oldest snapshots. Re-evaluate when: a `drizzle-kit` upgrade consumes older snapshots (`up`/`generate` fails citing a missing `*_snapshot.json`) or the diff history is needed for a schema audit. Then: restore from git history (`git checkout <sha> -- <path>`) or regenerate via `drizzle-kit` from the live database.

2026-10-20 hygiene pass: pruned `0117`–`0136` snapshots (16 files, ~16 MiB) back to the 8-snapshot cap after main drifted to 24; the cap test had been failing on main.

2026-10-26 hygiene pass: main was 198.00 MiB of 198 MiB and the drizzle cap test failing (12 snapshots, cap 8) after #23277 and neighbours. Pruned 0137-0140 (4 files, ~4.6 MiB) per the JOV-6671 rule; 0141-0148 remain. Tracked bytes 198.00 -> 193.54 MiB (4.46 MiB headroom). The vendored actions (JOV-8754, #22504, already merged) stay vendored: they exist to avoid GITHUB_TOKEN REST calls and are hash-verified against upstream, so deduping the two actions-cache bundles would need a custom build; budget unchanged.

### Review images: PR evidence stays on the PR

One-off PR evidence (before/after captures, QA stills, review screenshots) belongs on the PR as an attachment or an uploaded CI artifact, not in the tree. Committed copies outlive the review, nothing points at them, and they spend the shrink-only tracked-bytes budget; 2026-11 removed 55 such files (#25003). `scripts/lib/orphan-screenshot-guard.mjs`, run by `scripts/repo-hygiene-guard.mjs` (pre-commit and PR Size Guard), fails any `png`/`jpg`/`jpeg`/`webp`/`gif` under `docs/screenshots/` or `docs/pen-stills/` that no tracked file outside the image's own folder references by path or file name. An evidence bundle still counts as referenced: an image listed by a sibling file (README, `capture.json`, `holdout.json`) is live when a tracked file outside the folder names the folder (surface-census evidence, a test that reads the folder). A README inside the folder alone is not a reference. To fix a failure, delete the image and attach it to the PR, or link it from the doc, census entry or test that actually needs it. Tests: `scripts/lib/__tests__/orphan-screenshot-guard.test.mjs`.

### Repository-root allowlist

Stale audit, status, and one-off script files accumulated at the root (`*_AUDIT.md`, `.agent-status.json`, `run-checks.sh`, `test-homepage.*`). The 2026-10-20 pass deleted the dead ones and moved the JOV-2712 hardening bundle to `docs/hardening/`. To stop regrowth, `scripts/repo-root-allowlist.json` lists every tracked top-level file and directory; `scripts/repo-hygiene-guard.mjs` fails any added path whose first segment is not listed, and a guard test keeps the list equal to the tracked root. Put docs under `docs/` or `canon/`, scripts under `scripts/`, and run evidence outside git. Adding a root entry is a reviewed edit to the allowlist; retiring one removes it.

### Stale branch sweep

Remote branches grew to 7,752 by 2026-10-20 because GitHub only auto-deletes merged PR heads. Agent branches with no PR, closed-unmerged heads, and squash-merged heads that got later commits all stayed. `scripts/stale-branch-sweep.mjs` (policy in `scripts/lib/stale-branch-sweep.mjs`) is dry-run by default. With `--apply` it deletes a branch only when nothing can be lost:

- **Contained:** the tip is reachable from `main` and is at least 3 days old.
- **Archived:** the branch is idle for at least 14 days and has no open PR. Its tip is pushed to `refs/archive/<branch>` and read back at the planned SHA. Only then is the branch deleted, with `--force-with-lease` on that SHA.

The sweep never touches `main`, `gh-readonly-queue/*`, `backup/*` (hostops preservation owned by `scripts/lanes/worktree_sweep.py`), `release/*`, `dependabot/*`, a branch with an open PR, or a branch named in `--keep-file` (for example, one checked out in a local worktree). `refs/archive/*` is not fetched by the default refspec, so archived work costs clones nothing. To restore a branch, run `git push origin refs/archive/<branch>:refs/heads/<branch>`.

GitHub crons are frozen (JOV-INV-042), so `.github/workflows/stale-branch-sweep.yml` has no schedule. The Gem lanes clock fires `repository_dispatch` type `clock_stale_branch_sweep` weekly; that event applies unless `client_payload.apply` is `false`. The automation registry records the cadence. Manual `workflow_dispatch` is a dry-run unless `apply=true`. Each run uploads a `jovie-stale-branch-sweep/v1` receipt.

### Split a package or repository

All must hold for two consecutive 30-day windows:

1. **Coupling:** fewer than 10% of commits require atomic cross-boundary edits; no dependency cycle.
2. **Release cadence:** at least 80% of releases are independent; shared version/changelog stamping is unnecessary.
3. **Ownership:** one durable team owns compatibility, incidents, security, and deprecation.
4. **Build/cache:** at least 20% measured CI wall time or invalidated inputs disappear after cache effects.
5. **History/checkout:** candidate owns at least 25% of weight, and sparse/partial clone cannot remove half that cost.
6. **Operations:** access, secrets, releases, dependency updates, observability, rollback, and cross-repo changes have lower total operator cost.

Otherwise keep the monorepo and address the measured payload, build, or ownership problem directly.

## CI event fan-out budget

One event should start a known, small number of runs. Workflow chains (`workflow_run`) and pull-request metadata triggers (`edited`, `labeled`, `unlabeled`) multiply runs, and every run, even a skipped one, spends the shared GitHub event pipeline and run list; cancelled and successful bookkeeping runs also take the hosted job slots (about 60) and the shared `GITHUB_TOKEN` bucket that merge-gate jobs need.

Measured 2026-11-04 to 2026-11-10: 111,600 workflow runs for 415 merged PRs, 269 runs per merged PR; 32,213 runs (29%) skipped every job. Four workflows were over 95% skipped (Cheap Fixer, Legacy Human Hold Scrub, Security Suppression Audit, Auto-Merge Base Guard); their filters moved to the trigger in #25018, which took the declared total from 269.3 to 256.3.

Budget: **60 runs per merged PR** across all workflows. The registry ceiling starts at 300, about 10% above the measured 269 to 277 (the week moves with merge volume), so a nightly measurement is not red from its first run. It only goes down toward the target.

- Registry: `scripts/ci-trigger-registry.json` lists every workflow file, the exact triggers that may start it (`event`, `event:type`, or `workflow_run:<upstream>`) and its expected `runsPerMergedPr`. `budget.runsPerMergedPr` is the target; `budget.ceiling` caps the declared total.
- Gate: `scripts/ci-workflow-topology.test.mjs` fails when a workflow or trigger is not registered (fan-out triggers are named in the error), when a registered trigger no longer exists, when `runsPerMergedPr` is missing, or when the declared total passes the ceiling.
- Adding a trigger: run `node scripts/ci-trigger-registry.mjs --write`, which syncs triggers and leaves a new workflow's `runsPerMergedPr` null, then fill in the measured or estimated number. A new `workflow_run`, `edited` or `labeled` trigger needs a reason in the PR body. Prefer an event filter (`types`, `branches`, `paths`) or a reusable call from a workflow that already wakes on the event over a job-level `if:` that skips.
- Nightly measurement: the `fan-out-budget` job in CI Duration Ratchet (its existing 06:25 UTC schedule, so no new clock) runs `scripts/ci-trigger-budget.mjs` with the job's own read-only `GITHUB_TOKEN` through the shared client at `report` priority, about 200 calls. It fails when the measured 7-day runs per merged PR pass `budget.ceiling`, or when a workflow with 5+ skipped runs in a 6-hour sample skipped every job in more than 95% of its runs over both that sample and 7 days. It is not a PR check.
- Lowering the ceiling: after a fan-out cut lands, re-measure and lower `budget.ceiling` and the affected `runsPerMergedPr` in the same PR.

## Safe cleanup playbook

1. Run `node scripts/repo-hygiene-guard.mjs --diff-base origin/main --report repo-health-receipt.json` from exact main.
2. Run `pnpm knip`; confirm candidates with `rg`, manifests, registries, history, owners, and tests.
3. Hash duplicates; remove only paths with owned replacement proof. Export/catalog copies can both be valid.
4. Move ephemeral output to an ignored owned path or retained CI artifact; keep stable consumed manifests only.
5. Curate/split binary churn. Use an expiring exception only after promotion, never a global raise to land one change.
6. Run focused tests, typecheck/lint, hygiene, and Knip; retain the receipt and write durable decisions to GBrain.

2026-10-29 hygiene pass (ratchet): main was 197.49 MiB of 198 MiB. Pruned drizzle snapshots 0141-0149 (9 files, 10.29 MiB) and kept only the newest (`0151`), per the JOV-6671 rule; retention cap lowered 8 -> 3 (`MAX_RETAINED_DRIZZLE_SNAPSHOTS`). Tracked bytes 197.49 -> 187.20 MiB (about 10.8 MiB headroom); the budget stays 198 MiB and the `maxTrackedBytes` comment marks it as a ratchet. The clean line of `repo-hygiene-guard` now prints the budget and remaining headroom. New guard: tracked `*.gen.json` files over 1 MiB fail unless listed in `GEN_JSON_SIZE_ALLOWLIST`; none exist today (largest generated JSON is 216 KiB). Not touched: docs/screenshots evidence (moving off-repo in #23631), the investor-deck PDF and demo video (served at runtime), the vendored actions, and the registry-driven screenshot catalog.

2026-11-08 hygiene pass (ratchet): main was 207,612,930 of 207,618,048 bytes (about 5 KB headroom) and the drizzle cap test failing (8 snapshots, cap 3). Pruned drizzle snapshots 0151, 0160-0164 and 0177 (7 files) and kept only the newest (`0178`), per the JOV-6671 rule; every reader (`drizzle-kit generate`, the library migration tests, `scripts/lanes/migration_renumber.py`) reads the newest snapshot on the tip or older ones from git history. Budget unchanged.

2026-11-15 hygiene pass (ratchet): main was 207,147,754 of 207,618,048 bytes (about 470 KB headroom) with 4 drizzle snapshots (cap 3), and merge groups of queued PRs crossed the combined-tree budget, so the queue ejected members (#25591). Pruned drizzle snapshots 0178-0180 (3 files, about 3.69 MB) and kept only the newest (`0181`), per the JOV-6671 rule. Budget unchanged.

2026-11-17 hygiene pass (ratchet): merged main was 207,616,011 of 207,618,048 bytes (about 2 KB headroom), so this branch's 58,920 added bytes could not commit. Pruned drizzle snapshots 0181-0182 and kept the newest (`0183`), per the JOV-6671 rule. SQL and `_journal.json` stay. Budget unchanged.

2026-11-19 hygiene pass (JOV-13092): main measured 206,391,079 of 207,618,048 tracked regular-file bytes (99.41%, 1.17 MiB headroom) at `f55f7522` via `git ls-tree -r -t -l` with the same regular-file modes the merge_group counter reads, and the clean line of `repo-hygiene-guard` reproduced it exactly (the same audit first measured an earlier tip at 99.38%; main drifted on). The drizzle-snapshot lever is at its floor (1 of cap 3), and the Nov 12 reserve (superseded recert captures) has already landed, so the reclaim came from the dead-asset sweep instead: six unreferenced public files (3 `feature_*_linear_grey_notext` webp variants whose siblings are the consumed set, `hero/night-desk-mobile.webp`, `avatars/tech-talks.jpg` plus its sidecar; 88,184 bytes) with zero repo references outside `public/`. Top consumers are live or policy-protected: vendored action bundles 8.26 MiB, screenshot-catalog/current about 22 MiB, ui-escape-holdout 6.15 MiB, e2e baselines 8.26 MiB of the 12 MiB / 133-file budget, demo video 3.85 MiB, CHANGELOG 1.46 MiB, lockfile 1.25 MiB. New signal: `TRACKED_BYTES_PLAN_RATIO` = 0.9 with `trackedBytesBudgetPlanWarning` — a non-failing plan warning in the 90-95% band, emitted by `projected-tree-budget` (and the pre-push gate through it) so the next prune is scheduled before the 95% shrink-now line. Budget unchanged; the merge_group lane keeps its existing 95% annotation (its file is line-pinned).

2026-11-21 hygiene pass (RSI win #3 / MQ ejection): main tip measured 207,590,328 of 207,618,048 tracked regular-file bytes (99.99%, ~27 KB headroom). Cancel-cause evidence (`docs/metrics/merge-queue-cancel-causes-2026-11-19.md`) showed 58.8% of merge_group cancels were `other_workflow_eject` from PR Size Guard, almost all the combined-tree byte budget. Reclaim (budget unchanged): (1) convert the four remaining regular-file `public/product-screenshots/*` exports that byte-matched catalog images into tracked symlinks (same pattern as the other 37 exports; ~618 KB off the combined tree); (2) re-encode `public/demo/jovie-demo.mp4` 4037667 → 2118176 bytes (1280p CRF28) with `DEMO_VIDEO_MAX_BYTES` shrink-only ratchet; (3) require every registry public export to be a catalog symlink in `check-screenshot-catalog` so regular-file copies cannot reintroduce double-counted blobs. Working-tree after: ~205,052,999 bytes (~2.45 MiB headroom, 98.76%).

2026-11-21 hygiene pass (headroom audit): main measured 207,079,614 of 207,618,048 tracked regular-file bytes (99.74%) at `8c091d12`. The vendored `actions-cache` bundles are now minified at refresh time (`processing: minify/v1` in `.github/actions/vendor/manifest.json`; esbuild with `keepNames` and inline legal comments, `upstreamFiles` still pins the upstream hashes), cutting 6.75 MB to 2.65 MB. They stay vendored for JOV-8754. Budget unchanged.

2026-11-21 duplicate baselines fixed: the three identical groups the
2026-10-21 hash audit kept were not route or theme tripwires. Theme switching
ships off (`lib/theme/route-policy.ts`), so `pricing-dark`/`pricing-light`
became one shared `pricing.png` that the light test still compares against,
failing if light mode leaks out uncertified. `signin-dark`/`signup-dark` were
the retired Clerk "Configuration Error" card, still passing against the real
Better Auth form inside the dark-on-dark diff tolerance; that block is gone and
`auth-visual.spec.ts` covers both pages. The Growth deep links
(`admin-growth-outreach`/`-campaigns`/`-ingest`) photographed the page top, so
they now snapshot the accordion each link opens (`snapshotAccordion` in
`admin-surface-manifest.ts`), and `?view=campaigns`, which opens the same
accordion as outreach, shares its baseline (`snapshotSharedWith`). The
scheduled refresh writes the new outreach and ingest baselines.

2026-11-21 changelog receipts (headroom audit): 1.29 MB of the 1.56 MB `CHANGELOG.md` was the 17 hidden `daily-changelog-receipt/v1` comments, and 1.17 MB of that was each receipt's `audit` array: one row per unpublished candidate PR, re-listed every day (20-130 KB per publish) and never read back (`pending` and `deferred` carry the follow-up ids; the plan's `audit` still feeds the writer-proof attachment). Receipts now persist `auditCounts` (rows per reason), and each daily publish compacts older receipts the same way (`scripts/lib/daily-changelog-receipts.mjs`), so the writer frees about 1.2 MB on its next publish without an implementation PR touching `CHANGELOG.md` (JOV-5378). Full rows remain in git history. Budget unchanged.

2026-11-21 headroom alert (founder ask: "20% headroom should probably be an alert"): main measured 207,098,291 of 207,618,048 tracked regular-file bytes (99.75%) at `34c2e3c9`. The plan line moved from 90% to 80% (`TRACKED_BYTES_PLAN_RATIO` = 0.8), so every PR's projected-tree check annotates once free space drops under 20%. The lanes doctor now measures origin/main every tick with one local `git ls-tree -r -l` (regular-file modes only, budget parsed from `maxTrackedBytes` in this file's limits module on origin/main) and raises `repo-headroom-low` while free space is under 20%; it opens the usual "Symphony doctor: repo-headroom-low" Triage issue that Summer routes, and closes when main is back at or below 166,094,438 bytes. The fix is always a prune of dead or regenerable bytes, never a raise. Code: `scripts/lanes/repo_headroom.py`, tests `scripts/tests/test_repo_headroom.py`.

2026-11-22 visual baselines to Git LFS (founder decision: "LFS if we're on Team", then "We're on Team"): the 122 `apps/web/tests/e2e/__snapshots__/**/*.png` baselines (9.29 MiB) are Git LFS files from here on (`.gitattributes`). This is forward-only, with no history rewrite, so past blobs stay in history and clones keep working; tracked bytes drop from 188.61 MiB (95.26%) to 179.34 MiB (90.6%). How it holds: `setup-playwright` pulls them through `.github/actions/lfs-pull`, the only CI step that fetches LFS, from an Actions cache keyed by the pointers, so LFS bandwidth is spent only when a baseline changes (well inside the included 250 GiB/month). The refresh jobs in `visual-regression.yml` run `git lfs push` before each branch push, and `.husky/pre-push` runs `git lfs pre-push` (and refuses a push without git-lfs). A host that cannot reach the LFS upload API (cloud agent sandboxes) cannot push the pointers either, because GitHub refuses a push that names LFS objects it lacks (GH008). It first dispatches `visual-regression.yml` with `lfs_upload_glob` (for example `apps/web/tests/e2e/__snapshots__/**/*.png`): a forward conversion changes no bytes, so the job uploads main's plain blobs of the matching paths as the objects. Then it pushes with `GIT_LFS_SKIP_PUSH=1`. Locally: install git-lfs, run `git lfs install --local --skip-repo` once (husky owns the hooks), then `git lfs pull --include 'apps/web/tests/e2e/__snapshots__/**'` before running visual tests.

2026-12-22 hygiene pass (ratchet): main was 207,593,921 of 207,618,048 bytes (about 24 KB headroom) with 22 drizzle snapshots (cap 3), and the snapshot cap test was failing, so a branch adding 31 KB could not pass its pre-push check. Pruned drizzle snapshots 0183-0186 and 0189-0203 (19 files), per the JOV-6671 rule. Kept the newest (`0204`) plus `0187` and `0188`, which `library-version-stacks-migration.test.ts` reads by name. SQL and `_journal.json` stay. Budget unchanged.

### 2026-11-22: UI escape holdout captures to Git LFS

- `docs/screenshots/ui-escape-holdout/*.png` (27 captures, 6.1 MiB) now live in Git LFS.
- `scripts/invariants/ui-escape-holdout.test.mjs` still binds each capture to its reviewed SHA-256: from the PNG when LFS is pulled, from the pointer's oid (the SHA-256 of the same bytes) when it is not. The PNG header checks run whenever the PNG is present.
- The objects were uploaded from main with the visual-regression `lfs_upload_glob` dispatch before the conversion was pushed.

### 2026-11-22: product screenshot catalog to Git LFS

- `apps/web/screenshot-catalog/current/*.png` (53 images, 15.8 MiB) now live in Git LFS, which takes tracked bytes from 87.6% to 79.6% of the budget. The two onboarding captures that `ArtistProfileHowItWorks.tsx` imports at build time stay plain blobs, and so do the three catalog symlinks (Git stores a symlink as its target path, and LFS never filters one; `scripts/lib/lfs-blobs.mjs` skips mode 120000).
- The served copies at `/product-screenshots/*` are the `apps/web/public` symlinks into the catalog. Every Vercel build (staging and production in `production-release.yml`, the manual preview in `ci.yml`) pulls the catalog through `.github/actions/lfs-pull` before `vercel build`, and `materialize-vercel-static.mjs` refuses to deploy a pointer, so a missed pull fails the build instead of shipping broken images.
- `setup-playwright` pulls the catalog in every browser-test job (`product_screenshots`, default on). `check-screenshot-catalog.ts` counts a pointer at its image size, so its budgets hold either way.
- The screenshot refresh in `screenshots.yml` runs `git lfs push` before it pushes `screenshots/auto-update`.
- Locally: `git lfs pull --include 'apps/web/screenshot-catalog/current/*.png,apps/web/public/**'` before rendering marketing pages.
- An `lfs_upload_glob` dispatch of `visual-regression.yml` now runs in its own concurrency group; before this it shared `visual-regression-baseline-refresh` and cancelled a running baseline refresh.
- `apps/web/public/demo/jovie-demo.mp4` (1.9 MiB, the `/demo/jovie-demo.mp4` fallback when `DEMO_VIDEO_URL` is unset) moved to LFS in the same change, after main grew 2 MiB while it was queued. Every lfs-pull step above pulls `apps/web/screenshot-catalog/current/*.png,apps/web/public/**`, so the video arrives with the catalog. Tracked bytes on the branch: 79.82%.
- 2026-11-28: main grew 2.2 MiB more while the change was queued, so the served marketing art that only renders by string path went to LFS as well: the full-page demo profile mock, the phone bezel (`device-bezels/*.png`), the release covers (`img/releases/*.jpg`) and the page heroes (`images/hero/*.webp`), 2.4 MiB together. The pulls now take `apps/web/public/**`, so any later public LFS file arrives without a workflow edit, and `storybook-host.yml` pulls before its build. Tracked bytes on the branch: 78.90%.

2026-12-22 hygiene pass (ratchet, JOV-17401): main was 207,617,264 of 207,618,048 bytes (784 bytes headroom) with 22 drizzle snapshots (cap 3), so the merge queue ejected every PR that grew the tree (#29453, 207,618,263 bytes). Pruned drizzle snapshots 0183-0186 and 0189-0203 (19 files, about 24.2 MB) per the JOV-6671 rule. Kept the newest (`0204`), plus `0187` and `0188`, which `library-version-stacks-migration.test.ts` reads by name. `drizzle-kit generate` reports no schema changes and `drizzle-kit check` passes both before and after. SQL and `_journal.json` stay. Budget unchanged.
