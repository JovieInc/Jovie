---
paths: [".github/**", "scripts/*deploy*", "scripts/*release*", "docs/PR_FLOW.md", "RELEASE_CHECKLIST.md"]
---

# Release: PRs, Ship, Deploy

PR discipline, ship validation, branch strategy, deploy flow, bot-review blocking.

## PR Discipline (Required)

### Size Limits

- Max 75 files changed per PR (excluding lockfiles, generated files, snapshots, svg)
- Max 1500 lines of diff (additions + deletions) — enforced by `pr-size-guard.yml`
  (repo vars `PR_MAX_LINES`/`PR_MAX_FILES` = 1500/75; workflow fallback defaults
  are 800/40); approved mechanical codemods use `big-pr`
- If a task requires more, split into a native GitHub stacked-PR sequence with
  clear dependencies; push each layer normally, open children against their
  immediate parent while draft, then retarget/rebase each child onto `main`
  after its parent lands (see [`.claude/rules/pr-stacking.md`](pr-stacking.md))

### Pre-Push Gate

The gstack skill pipeline handles verification. The standard agent workflow:

1. `/qa` — Systematic QA testing (skip if already run manually)
2. `/review` — Pre-landing code review (skip if already run manually)
3. `/ship` — Tests, review, PR creation/update (no feature-branch version bump)
4. `/land-and-deploy` — Merge, CI wait, deploy verification
5. Main/release path — run `pnpm version:stamp` to stamp the merged release fan-out, then `pnpm version:check`

`/ship` runs typecheck, lint, and tests as part of its pre-flight checks. There is no separate `/verify` step.

### Bug-to-Test Gate (required before `/ship`)

Bug fixes must ship with regression test evidence. Before `/ship`, run:

```bash
pnpm --filter @jovie/web run test:bug-to-test
```

- **Pass:** continue to `/ship`.
- **Fail:** add/update the smallest executable regression test. A rare exception
  must name bounded scope, rationale, independent approval, expiry, review
  trigger, and residual count; `bug-to-test: satisfied` or a one-line waiver is
  not evidence.
- `/ship` Step 3.35 re-runs this gate and blocks PR creation when evidence is missing.

Sonar repairs additionally follow JOV-INV-036 in
`.claude/commands/sonar-fix.md`: source finding keys and root cause map to a
detector, original-defect-failing proof, exact-head CI, protected merge, and a
fresh post-merge analysis. `opened`, `merged`, and `scan-confirmed` are distinct.

**IMPORTANT:** Always run `pnpm biome check --write apps/web` before pushing so formatting issues are fixed in-place. The pre-push hook calls `biome check .` (read-only) and will reject pushes with formatter violations.

First coherent checkpoint: [draft-first rolling CI](../../docs/PR_FLOW.md#draft-first-rolling-ci-contract).
`JOVIE_PUSH_PHASE=publication git push` is the default; qualification remains
required before ready/landing.

### One PR = One Concern

- Each PR addresses exactly one Linear issue or one bug fix.
- Mark the Linear issue `In Progress` before you start editing files (see `.claude/rules/linear.md`).
- No drive-by refactors, no "while I'm here" changes.
- If you find a related issue, create a separate Linear ticket.

### Branch Hygiene

- Root PRs and children being retargeted after a parent lands must rebase on
  `main` before becoming ready or entering the queue (never merge `main` into a
  branch). A dependent child may initially push its immediate-parent base while
  draft; follow the native stacked-PR handoff in `pr-stacking.md` before readying.
- **History Sanity Check:** Before starting work or rebasing, verify the branch shares a recent ancestor with `main`. Use `git merge-base main <branch>`. If the result is empty or the branch is >5,000 commits behind, it is a zombie; re-plant it onto a fresh `main` base instead of rebasing.

- **Agent routine waves:** `tim/jov-*` → `integration/loop-{domain}` → train PR →
  `main` (see [`.claude/rules/ci-branching.md`](ci-branching.md)). An explicitly
  authorized dependent stack is the exception: use the native root-to-`main`,
  child-to-parent-draft, then retarget/rebase sequence in `pr-stacking.md`.
- **Hotfix:** `hotfix/*` PRs may target `main` with full CI.
- If a PR has been open >24h without progress, close it and re-create from fresh integration base or `main`.

### Incremental Shipping (Ship Fast, Fail Fast)

- When a command produces multiple independent fixes, ship each as its own PR.
- **Open a draft PR on first push** — root PRs target `main`; dependent children
  target their immediate parent and stay draft/unenrolled until retargeted.
  Source CI begins when the PR targets `main` (or a supported integration base),
  giving early feedback without violating stack order.
- Push frequently — concurrency groups cancel stale CI runs automatically.
- Run `/ship` when ready — it detects the draft PR and promotes it to ready-for-review.
- CI runs in parallel on eligible root/integration PRs while the agent continues
  working; dependent children receive source CI after the parent lands and the
  child is retargeted/rebased to `main`.
- This preserves throughput without enrolling a child against an unlanded base.
- If a PR fails CI, fix and push again; don't create a new PR.
- Enable auto-merge only after the PR is marked ready (not while draft).

### Draft PR First Workflow (Parallel Agents)

AI agents MUST follow the "draft PR first, commit often" pattern for all non-trivial work:

1. **First commit on branch:** Push immediately and open a draft PR. For a root
   layer, target `main`; for a dependent layer, target the immediate parent:
   ```bash
   git push -u origin <branch-name>
   gh pr create --draft --base <main-or-immediate-parent> --title "WIP: <description>" --body "Draft — CI feedback loop in progress"
   ```
   Keep the dependent child draft and unenrolled until its parent lands; then
   follow [`pr-stacking.md`](pr-stacking.md) to retarget, rebase, and verify.

2. **Iterate on CI feedback:** Push frequently. Each push triggers CI with cancel-in-progress (stale runs are automatically cancelled). Check CI status:
   ```bash
   gh pr checks <pr-number> --json name,state,conclusion
   ```
   Fix failures, push again.

3. **Finalize:** When CI is green and code is ready, run `/ship`. The ship skill detects the existing draft PR, updates its title/body with the standard template, and marks it ready for review.

**Why draft PRs first:**
- CI catches build failures (now a merge gate), type errors, and test regressions within minutes.
- Parallel agents see each other's in-progress branches via PR list.
- Concurrency groups cancel stale CI runs automatically — frequent pushes are cheap.
- The PR summary comment gives a structured view of all check statuses.

## PR Labels (Required)

Labels are part of the CI control plane, not just project organization. Apply intentionally.

- Heavyweight verification (E2E, smoke, preview, Lighthouse, a11y, Storybook, or full builds with secrets) never starts from a source-PR event or label. Use the hosted manual `CI` dispatch, a bounded repository event, or the scheduled/nightly lane.
- For changes affecting deploy behavior, migrations, auth, billing, middleware/proxy logic, environment/config loading, or another high-risk flow, record the risk classification and run only the specific manual deep evidence that materially reduces risk.
- Build, Neon, E2E, Lighthouse, a11y, Storybook, layout, golden-path, and
  extended-smoke lanes do not auto-start from source-PR paths or risk
  classification. No PR label allocates the evidence set. These heavyweight
  lanes stay outside required source `PR Ready`; the native merge queue enforces
  deterministic combined-head evidence for only the selected product lanes.
- `testing`, `deep-ci`, `launch-candidate`, and `deploy-preview` are metadata only. They have no CI fan-out semantics.

- Do not use `needs-human`, `tim-hold` or `do-not-merge` as a PR enrollment hold; they are retired and a scrub deletes them (EVENT 2026-10-28). If completion requires a
  physical action only a human can perform (sign an agreement, rotate a key,
  flip a dashboard toggle), ship the code path disabled or keep the external
  action unsubmitted and track that authority gate separately.
- **Do NOT use `needs-human` for taste/design issues** — taste is advisory and routes to LLM review, not a human queue.

- Use `automerge` only when the required machine gates below are present.

- For a bounded preview, dispatch `CI` on the exact ref with `run_preview_deploy=true` (optionally setting `preview_work_id` / `preview_reason`). External Vercel preview status remains informational.
- Hosted previews and ephemeral databases are explicit, expiring exceptions (JOV-5941). A source PR never auto-creates them: the Vercel Git integration skips every non-`main`/`production` ref (`ignoreCommand` in each `vercel.json`), while database-risk merge-group heads may create one bounded Neon branch for required certification; other Neon branches remain manual or scheduled. Every admitted environment carries the `jovie-preview-env-admission/v1` contract (work ID, exact SHA, policy, reason, required evidence, owner, surface, created/expires, cleanup trigger + expected proof, cost budget) emitted by `scripts/ci/preview-env-admission.mjs`, and lifecycle cleanup is enforced by hard TTL plus the daily `neon-scheduled-cleanup.yml` reconciler. The canonical registry of admitted creation sites is `.github/preview-env-registry.json`; the machine guard `scripts/lib/__tests__/preview-env-contract.test.mjs` fails when any workflow creates previews/databases outside it. The Ovie HUD (`/hud`, "Env exceptions" section) shows active exceptions with owner, age, cost budget, evidence purpose, and cleanup state.
- Do **NOT** add a label expecting it to start preview or deep CI.

- Do **NOT** add `skip-migration-guard` unless a human explicitly instructs you to bypass the migration guard for that PR.
- If a migration-related PR seems to require `skip-migration-guard`, keep the bypass absent and repair the migration until the machine gate passes.

- Taste gate labels (`needs-human-taste`, `needs:taste`) are **advisory and do not block merge** per the 2026-07-06 autonomous shipping policy. Taste-flagged PRs route to strong LLM review and ship. Do not hand-edit these labels; the classifier owns them.

## Auto-Merge Path Guardrails

All PRs land autonomously. High-risk paths require stronger machine evidence.

**Auto-merge requires targeted deep evidence:**

| Path / Area | Why |
|-------------|-----|
| `/api/stripe/`, `/api/billing/` | Money — billing bugs cost real revenue |
| Auth middleware, Clerk sync, `proxy-state` | Identity — broken auth locks out users |
| Onboarding flow (`app/(onboarding)`) | First impression — broken onboarding kills conversion |
| Leads/outreach pipeline | Growth engine — silent failures lose prospects |
| Profile ownership / claim flow | Trust — incorrect ownership = legal + trust risk |

**Auto-merge ALLOWED (CI-gated, no manual review needed):**

| Change Type | Examples |
|-------------|---------|
| Docs / copy / README | Markdown files and legal copy; never pre-land `CHANGELOG.md` |
| Tests (unit, integration, e2e) | `*.test.ts`, `*.spec.ts`, test fixtures |
| Style-only | CSS, design tokens, Tailwind config |
| Dependency bumps (non-breaking) | Lockfile-only, patch/minor version bumps |
| Linting / formatting fixes | Biome auto-fixes, whitespace, import sorting |

When evidence is incomplete, keep remediation running until the relevant machine gate passes.

## Pre-PR Checklist (required before opening any PR)

1. **Open a draft PR early** — push your first meaningful commit and create a draft PR immediately.
2. **Iterate** — push frequently, let CI catch issues, fix and push again.
3. **When ready to ship:** run `/qa` → `/review` → `/ship` (skip `/qa` or `/review` if already run manually).
4. `/ship` handles tests, review, commit, push, and PR creation/update. It must **not** edit `CHANGELOG.md` or bump the version fan-out (`VERSION`, `version.json`, package versions) — see "Version Stamping (main-only)" and "Changelog" below.
5. `/land-and-deploy` handles: merge, CI wait, deploy verification.
6. The finishing agent requests GitHub's normal Merge when ready for the
   qualified exact head:
   `node scripts/merge-queue-backend.mjs check-reenroll <pr> && gh pr merge <pr> --auto --match-head-commit <head-sha>`.
   A PR the queue ejected for failed checks must not be re-enqueued at the same
   head: push a repair first. Re-enqueuing a rejected head poisons and rebuilds
   every merge group behind it (JOV-6620).
   Never pass `jump: true` to `enqueuePullRequest` yourself, and never dequeue
   and re-enqueue to change a PR's position. A jump restarts merge groups already
   building, so CI starts over. On 2026-10-31, unbounded agent jumps stalled the
   queue. Only `merge-queue-green-enroll.yml` may jump, under
   `scripts/lib/compounding-queue-jump.mjs` (`MAX_JUMPED` 2 per `JUMP_BATCH_S`
   3600s, anti-starvation, eligibility checks; `main-red-revert` exempt from the
   cap). If a fix has to land first, label it `compounding` and let Green Enroll
   admit it; do not jump it yourself.
   Do not wait for the retired Auto-Enroll controller. GitHub owns required
   checks, native queue groups, and final merge; do not bypass them.
   Do not add, read, or retain the retired `merge-queue` label; authoritative
   membership is `isInMergeQueue` plus a positioned `mergeQueueEntry`.

## Conventional Commits Required

Use `type(scope): description` with a header of at most 100 characters (commitlint enforces it); the org-wide rule lives in `~/.claude/CLAUDE.md` §5.

## Ship Validation (CodeRabbit Issue Planner Instruction)

When generating implementation plans for Linear-tracked work, the plan MUST include a final **"Ship Validation"** phase as the last step. This phase ensures all changes pass quality gates before a PR is opened. GitHub Issues are not an intake fallback.

The validation phase must instruct the coding agent to run:

```bash
pnpm run typecheck && pnpm run biome:check && pnpm run test
```

**Requirements for the Ship Validation phase:**
- All TypeScript type checks pass (zero errors)
- All Biome lint and formatting checks pass (zero errors)
- All unit tests pass
- If any check fails, fix before proceeding to PR creation

## Branch Strategy

```
feature/* ──► main (CI deploys to staging, then promotes to production)
```

- **NEVER** push directly to `preview` or `production`.
- All changes require PR review.

## Bot Review Comments Are Advisory

**Bot review comments are informative, not blocking.** Per the Autonomous Shipping Doctrine (2026-07-06), correctness is a machine job. CI gate failures are the only pre-merge blockers. Review unaddressed bot comments post-merge and triage them as follow-up issues.

### Bots to check

- `sentry[bot]` (Sentry Seer, `<!-- BUG_PREDICTION -->` comments; retiring
  into the local gate)
- `coderabbitai[bot]` (CodeRabbit)
- `greptile-apps[bot]` (Greptile)

### Resolve bot threads yourself (founder rule, 2026-11-11)

Resolve bot review comments yourself after you fix or answer them; leave
human comments for their author. Fix a real finding on the same PR, or reply
with the evidence that it is wrong, then resolve the thread
(`resolveReviewThread`, or the GitHub MCP `resolve_review_thread` tool).
Never resolve a thread a human started or replied in. A bot thread never
holds a green PR: once PR Ready is green on the head, Auto-Ready Agent
Drafts resolves the bot threads still open (`scripts/lib/bot-review-threads.mjs`).

### How to check

```bash
REPO=$(gh repo view --json nameWithOwner --jq '.nameWithOwner')
PR_NUMBER=$(gh pr view --json number --jq '.number')

gh api "repos/$REPO/pulls/$PR_NUMBER/comments" --paginate \
  --jq '[.[] | {id, author: .user.login, path, line, body, html_url, in_reply_to_id, position}]'
```

### Classification

For each **root** comment (where `in_reply_to_id` is null) from the bots above:

1. **Stale** — `position` is null (code moved past it) → skip
2. **Nitpick** — body starts with `[nitpick]` or `**nitpick**` → skip in the report
3. **Open** — none of the above → list it as advisory

A reply, from a human or an agent, is not evidence of a fix. Close a finding only
with evidence on the current head: `fixed-and-reverified` (a regression test or
re-review on the new head) or `dismissed-with-evidence` (code or test shows the
claim is false). The author fixes verified findings on the same PR before requesting merge; none of
these states is a merge gate.

### When flagged

- List each open comment: `file:line` — first 80 chars of body — permalink
- Recommend: "Run `/review` to triage bot comments, or reply to each comment on GitHub"
- These are **advisory** — they do not block merge

### In the readiness report

```
BOT REVIEWS
├─ Sentry:       N open (advisory)
├─ CodeRabbit:   N open (advisory)
└─ Greptile:     N open (advisory)
```

## Deploy Configuration

- Platform: Vercel
- Production URL: https://jov.ie
- Staging URL: https://staging.jov.ie (Vercel preview alias)
- Deploy controller: `.github/workflows/production-controller.yml` authorizes
  the exact successful `CI` attempt and holds the repo-wide production lease;
  supersession is event-driven (exact main + merge-queue state), so a current
  generation with an empty queue proceeds without a fixed delay and any
  bounded wait derives from queue depth with an explicit benefit and deadline;
  `.github/workflows/production-release.yml` owns staging, canary, promotion,
  observational gates, and the sole rollback job.
- Merge method: squash (merge queue)
- Project type: Web app (Next.js monorepo)
- Post-deploy health check: https://jov.ie/api/health/deploy

### Deploy flow

- Deploy trigger: a completed successful `CI` workflow run for the exact current
  `main` SHA, with Vercel Git auto-aliasing disabled in `vercel.json`
- Staging deploy: `vercel deploy --prebuilt` → preview URL → `vercel alias` to `staging.jov.ie`
- Canary verification: health check + homepage + profile route against `staging.jov.ie`
- Production promotion: `vercel promote` after canary passes
- Post-promotion: Sentry and OAuth gates emit `passed`, confirmed `failed`, or
  uncertain `error`; only confirmed structured regressions authorize the one
  centralized rollback owner, while uncertainty fails red without rollback.
- Deploy status: exact staged/canonical deployment evidence, observational gate
  outcomes, immutable public/home/Lighthouse probes, final current-main proof,
  and the `Production Verified` generation marker.

### Custom deploy hooks

- Pre-merge: typecheck + lint (CI fast path, ~10–15s)
- DB migrations: run against the isolated staging database (Doppler `stg`) before staging deploy, then against production in `migrate-production` before promotion; additive only
- Deploy trigger: automatic after successful exact-attempt `main` CI authorization
- Health check: https://jov.ie/api/health/deploy (anonymous `{healthy:true}` or legacy `{"status":"healthy"}`; checks require admin or `CRON_SECRET`)

## Version Stamping (main-only)

**Version stamping is main-only. Feature branches and their PRs MUST NOT bump the version fan-out.** This prevents recurring merge conflicts where concurrent PRs all edit the same version lines.

**Protected version fan-out files (do NOT bump on feature branches):**

- `VERSION`
- `version.json`
- the `version` field of root + workspace `package.json` files (`apps/*`, `packages/*`)
- any `CHANGELOG.md` edit (dated headings and `[Unreleased]` notes alike)

**What feature branches MAY do:**

- Edit `package.json` for dependency/script changes — only the `version` field is protected.
- Record factual release evidence in the Linear issue and PR body. They may not
  create a branch-local changelog or release-note fragment.
- Desktop PRs may change `apps/desktop` without `CHANGELOG.md` or `VERSION`.
  `scripts/desktop-release-guard.mjs` admits that desktop-only shape, fails
  closed on those pre-land artifacts, and still allows explicit
  `.github/workflows/desktop-release.yml` maintenance. Recorded handoff
  evidence does not override the pre-land CHANGELOG ban.

**Enforcement:** `scripts/version-fanout-guard.mjs` runs in CI (`ci-deterministic` job) and fails any non-`main` branch that writes the fan-out, including any `CHANGELOG.md` edit. Pre-land CHANGELOG diffs also fail merge-queue admission (`scripts/lib/pre-land-changelog.mjs`); native admission independently rejects every PR that touches `CHANGELOG.md`, including legacy/release-prefixed branches. The fan-out guard auto-skips on `main`, `master`, `production`, and `release/*`, `hotfix/*`, `train/*`, `integration/*` branches (the release/integration path). Run locally with `pnpm version:fanout-guard`.

**Stamping on main:** After merge to `main` (or from the release workflow), run:

```bash
pnpm version:stamp        # bump CalVer, write fan-out, promote [Unreleased] → dated heading
pnpm version:check        # validate consistency
```

`scripts/version-stamp.mjs` computes the next `YY.M.PATCH` (increment PATCH within the month, reset to 0 on month rollover), writes all fan-out files, and re-opens a fresh empty `## [Unreleased]` section. Use `--dry-run` to preview or `--set <version>` to stamp an explicit version.

## Changelog

**Implementation PRs must not add or edit `CHANGELOG.md`.** The file is
release state, not branch state. Branch-local Unreleased notes collide in
native merge groups (ALLGREEN until 2026-10-29, HEADGREEN now; GitHub's server merge ignores local
`merge=union`). A user-visible change earns exactly one What's New bullet only
after land/runtime proof, written through the existing release/UI receipt path
(`apps/web/components/jovie/feature-intro-catalog.ts` plus the post-land
`pnpm version:stamp` path). Internal-only work emits no vanity bullet. Linear
and the landed PR remain the source evidence; no changelog fragments or
parallel release-note store.

The legacy `merge=union` attribute is not admission authority. GitHub's native
merge queue does not honor it, and native admission rejects the file before a
group can collide. The dated release heading is stamped on the main/release
path by `pnpm version:stamp` — never add a dated `## [X.Y.Z] - DATE` heading
on a feature branch.

**Customer-friendly format:** The changelog is rendered on the public `/changelog` page, RSS feed, and subscriber emails. Follow these conventions on the stamp/release path:

- **Summary blockquote:** Add `> plain-language summary` (max 3 sentences) right after the version heading. Written for non-technical users (artists, fans, investors).
- **`[internal]` prefix:** Tag developer-facing entries with `- [internal] ...`. These are hidden from the public page, RSS feed, and emails but preserved for developer reference.
- **Plain language:** Public entries should avoid jargon. Write what changed for the user, not how it was implemented. Example: "Tips now process correctly" not "Stop capture-tip infinite Stripe retry loop".
- **Hidden releases:** Releases where ALL entries are `[internal]` are completely hidden from public surfaces.

**Shared parser:** `apps/web/lib/changelog-parser.ts` is the single source of truth for changelog parsing in the Next.js app (page + RSS feed). `scripts/lib/changelog-parser.mjs` is the Node ESM version used by the email send script.

**Customer outcome metadata:** New customer-code PRs created from 2026-10-03
UTC must include the explicit public/internal decision in
[the customer publication contract](../../docs/CHANGELOG_PUBLICATION.md).
Approved public copy groups by outcome, carries customer-path evidence, and
publishes only after exact production verification. Internal changes explicitly
set `releaseWorthy: false`. The source gate enforces this decision without
requiring release artifacts on implementation branches.

**Post-merge emails:** After a PR merges to main, run `pnpm changelog:send` to email all verified changelog subscribers (requires `RESEND_API_KEY`, `DATABASE_URL`).

**Spam protection:** `changelog:send` enforces a 24-hour cooldown between product update emails. If subscribers were emailed within the last 24h, the send is skipped automatically. Use `--force` to override for critical announcements.

## Production Release Routing Invariant

A coalesced release wave must never route from only the newest merge receipt.
The Production Controller anchors to the exact SHA currently served by the
canonical production alias, requires its payload-bound verified deployment
marker, and classifies the complete first-parent delta to current main. When
that range affects Web, the latest Web-affecting combined head must have one
exact passing product-lane receipt before any production mutation. A no-op
marker is authoritative only when it records the deployed base, contains no
Web lane, and is bound to the exact controller attempt.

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
