# Merge Queue (GitHub native)

`main` merges through GitHub's native merge queue. The live repository variable
is `MERGE_QUEUE_BACKEND=native`, and ruleset `Main Branch Protection`
(`10512119`) owns queue admission and combined-head validation. Dependent PRs
may temporarily target their immediate parent, then are retargeted and rebased
onto `main` after that parent lands. There is no second landing transport.

Steward decisions (proven-culprit dequeue, flake handling, failure class to guard) live in
[`canon/MERGE_QUEUE_STEWARD.md`](../canon/MERGE_QUEUE_STEWARD.md).

## How a PR lands

1. Open a root PR against `main`. A dependent child may instead target its
   immediate parent while both are open, but it must remain draft and must not
   be enrolled while that parent base is live. Do not add `merge-queue`.
2. After the parent lands, retarget the child to `main`, rebase it from the
   recorded parent tip, and prove its exact remote head lease and semantic
   ancestry. Mark the child ready and request GitHub's normal Merge when ready
   for its checked head. Do not use `--admin` or add `merge-queue`.
3. GitHub validates required source checks and admits the PR to its native
   merge queue. `ready_for_review` never launches a second source CI flight.
4. GitHub creates a synthetic `merge_group` head against current `main` and
   waits for the same required contexts on that exact combined SHA.
5. GitHub squash-merges the green queue entry. `linear-sync-on-merge.yml`
   projects the issue through `Merging` and `Validating` from deployment and
   required receipts. Merge alone never means `Done`; see the
   [Linear evidence contract](../.claude/rules/linear.md).

Do not directly merge queue-eligible PRs or use a second transport. GitHub's
normal Merge when ready records intent and owns admission.

## Required contexts and CI stages

Branch protection pins aggregate contexts only—never individual CI jobs.

When changing a protected aggregate's `needs`, update its exact inventory in
`scripts/lib/__tests__/ci-fast-merge-queue-compatibility.test.mjs` in the same PR.
Source Validation runs this inventory through `pnpm ci:control:test`; combined
heads run it again against the actual queue tree.

| Context           | Source PR                                                                                                                | Native `merge_group`                                                                                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PR Ready`        | Path selection, risk classification, `ci-fast` (including the portable iOS contract), diff secret scan, Golden Path Lock | Path selection, risk classification, `ci-fast`, 14 web unit shards + `packages/ui`, one hosted build + layout workspace, diff secret scan, Golden Path Lock; records `Merge Suite Scope / full_web_units` as its last step, before the job goes green, so main can reuse the queue proof without waiting for another runner (JOV-17980). An `ordinary_admission` scope must not authorize that skip. Path-selected iOS/Mac Fast Unit is deferred off the queue (hosted macOS pool) and recovered on queue-proven main via `ci-apple-post-queue`. |
| `Migration Guard` | Path-gated migration policy                                                                                              | Re-emitted and evaluated on the combined head                                                                                                                                        |
| `Fork PR Gate`    | Human approval policy for external forks                                                                                 | Revalidates every exact group member before emitting the combined-head context                                                                                                       |
| `PR Size Guard`   | Source-diff size policy                                                                                                  | Revalidates every exact group member before emitting the combined-head context                                                                                                       |
| `Company guards`  | Shared company guard suite (size baselines, canon guards)                                                                | Runs on merge_group, so queue entries report it directly                                                                                                                             |

### GITHUB_TOKEN budget per group

Green Enroll uses its existing repository `/rate_limit` sample before spending
a retry, removing a breaker marker or enqueueing. Reserve one normal proof
for each of eight parallel groups: two ref reads, two check pages and two
GraphQL membership reads per group. The repository bucket also serves the
external checks; the CI app that writes statuses is not a substitute for it.
An insufficient or stale sample leaves `jovie-queue-budget/v1` pending on
the source SHA. The next event or existing supply backstop rechecks eligibility
and clears that status on recovery. This is not a required check or a lease.

Inside the queue, admission samples the actual read token and switches to
the repository token on app exhaustion. Both attempts share the same ten-minute
proof deadline. The active queue timeout was 15 minutes on Dec 15, 2026;
extending the Actions timeout cannot preserve a queue position through an
hourly reset. Compare quota ejections and merge-group p50 over 48 hours
after rollout; an unavailable ejection ledger is not a zero.

Default-branch workflows share one GITHUB_TOKEN REST bucket (5,000 calls/h, measured 2026-10-21 by the `api-quota` notices; demand was ~4,500/h),
and each rebuild runs a group's CI again. In a green merge group, ci.yml jobs
other than Merge Group Admission spend no REST calls. Their token-bearing steps
only authenticate git fetches, which are git traffic and not REST, or they never
run in merge groups, or they return before reading (the report-only
security gate), or they are path-gated to DB/schema groups. Supersede cancels
cost one call per superseded run. Admission's reads, and the Fork PR Gate and
PR Size Guard member policy, are budgeted in their own scripts.
`scripts/lib/__tests__/merge-group-token-budget.test.mjs` lists every
token-bearing step with its per-group cost. A new one fails that test until it
is classified, and the green-group total must stay at 5 or less.

### Red lanes do not rebuild the queue

A failed merge-group lane used to post a failing `PR Ready` commit status
immediately (`ejected before the slowest lane`). GitHub ejected that entry and
rebuilt every group behind it. Each rebuild ran PR Size Guard and Merge Group
Admission again on the shared GITHUB_TOKEN bucket (5,000 REST calls/hour),
which is what exhausted the quota before the hourly reset. A red lane no longer
posts that status. `ci-merge-group-ready` still runs with `always()` and fails
`PR Ready` when the group is actually red, so the entry is ejected once, after
the lanes already in flight finish. No job in `ci.yml` holds `statuses: write`.
`scripts/lib/__tests__/merge-group-fail-fast.test.mjs` locks that.

### One runner for the end-of-run summaries

In a merge group, `ci-fast (structural lanes)`, `ci-fast` and
`Product Lane Receipt` run as steps of `ci-merge-group-ready`, before
`Evaluate combined-head checks`. As separate jobs they waited for four runners
in a row after the last test job (JOV-18258). Pull requests and pushes to
`main` keep the separate jobs. `scripts/lib/merge-group-folded-summaries.mjs`
splits `PR Ready` back into one record per summary for the hold, re-arm,
breaker and ejection-ledger readers; it finds them by step name, so rename a
summary step there too.
`PR Ready` keeps its two-minute limit. The exact-head checkout gets 40 seconds
for Git transport, including retries. That leaves 80 seconds for setup and
the summaries; the four old jobs together took at most 62 seconds in 118
completed groups sampled on Dec 26–27, 2026. An exhausted checkout fails the job.
Rerunning only a failed `PR Ready` works: it downloads each lane artifact by the
attempt that uploaded it, and uploads its own `product-lane-final`.
`scripts/lib/__tests__/merge-group-folded-summaries.contract.test.mjs` fails if
a summary goes back to its own chained job.

Preview, Neon, E2E, dashboard Lighthouse (main push, JOV-17045), a11y, Storybook,
golden-path, and extended-smoke lanes are hosted manual, scheduled,
repository-event, or post-merge work. They
never start from the source-PR event and are not required source `PR Ready`
leaves. On `merge_group`, **Storybook Surface Matrix** runs only when
`run_storybook_a11y` selects UI/story paths (not every `run_web` diff). A job
still running when main looks neither files nor closes a repair issue, and
main does not wait for it. `merge-queue-advisory-report.yml` reports that lane
once after the queue CI run finishes: a failure files one issue, and a pass
resolves the open one. The same fingerprint means main's finished-lane report
and that later report are one issue.
**Visual Snapshot Compare** runs only when `run_homepage_visual` or
`run_marketing_dom` is true (JOV-17165). Main push and nightly/scheduled lanes
still own full-surface Storybook and visual proof when the queue skipped them.
No PR label fans out CI. Full security and CodeQL scans remain
post-merge/nightly;
the fast diff secret scan gates source and combined heads.
The full iOS simulator UI and screenshot regression runs only for an authorized
iOS TestFlight generation and must pass before upload.

## Typecheck/lint reuse on the exact same tree (JOV-12618)

Merge groups re-run `ci-fast` typecheck and lint by default. They skip those
lanes only when every condition holds (JOV-13081):

1. The merge_group **tree SHA** equals the queued PR's **source head tree SHA**.
2. Source Validation already concluded **success** on that exact source head.
3. Decision fails open on any lookup error (full typecheck/lint runs).

Reusable (skippable) lanes: `typecheck`, `web-tests-typecheck`,
`web-stories-typecheck`, `biome`, `shadcn-lint-contracts`, `scripts-typecheck`.

Always keep running in the merge group (base-sensitive, combined-head, or
proof-inequivalent to Source Validation):

| Check | Why it stays |
| --- | --- |
| CI/release incident prevention contract | Every-head receipt; dependency-free |
| `eslint-server-boundaries` | Lane uses `--no-inline-config`; SV `lint:eslint:changed` honors inline disables |
| `guardrails` (proxy) | Path + product-lane sensitive |
| `design-exception-registry` and other design ratchets | Compare against the group's base / trusted tip |
| `source-guards`, `copy-gate`, `node-runtime-contracts` | Read disk / base-bound contracts |
| `structural` (+ python/web/lanes shards) | Combined-head structural inventory |
| `merge-group-guards`, billing/profile admission | Queue-only or product-lane proof |
| Ovie typecheck / build / Storybook / unit shards | Combined-head product evidence |

Admission exports `source_head_sha` (already known from the live queue) so the
reuse step spends no extra GraphQL. REST proof lookup runs only on same-tree
candidates (~3/10 groups in the Nov 19 sample), against the workflow-scoped
`actions/workflows/source-validation.yml/runs` endpoint (`per_page=100`) so
other PR workflows cannot hide the green proof.

### Exact-input proof comparison (TIM-184)

`MERGE_GROUP_LOCKFILE_PROOF_COMPARE=true` enables comparison only. The
`Lockfile Specifier Preflight` always executes, and its existing name and
dependencies remain required. Source Validation records a proof marker only
after its actual `types` contract passes. The queue uses the admitted PR
number and head, the latest matching first-attempt same-repository source
run, and the marker from the executed `types` job. A skip, missing marker,
lookup error, or different key never counts as a match.

The key binds the checker bytes, Node runtime, workspace declaration,
lockfile and ordered workspace manifests. The checker computes its key and
verdict from the same in-memory inputs. The `merge-group-lockfile-proof`
artifact reports comparison latency and result; matching keys with different
verdicts fail the product receipt. Opting in also requires the comparison
runtime and its artifact upload to succeed. A missing artifact is not a match.

This pilot does not accelerate the queue. Do not extrapolate lockfile hits to
affected Turbo tasks, structural suites, or other base-sensitive checks.
Before proposing a live switch, review the producer trust boundary, shadow
false positives, missingness, and required-path replay. Reuse activation
requires Tim's approval and a separate change.

## Queue parity: the queue is a re-check, not a first check

The queue exists to catch one thing: two green PRs that break each other. So:

1. Every job the queue requires (the job behind each required context on
   `merge_group`, plus its transitive `needs` that can run there) has a job
   required on `pull_request` that runs the same command, or a dated exemption.
2. A job whose inputs are only the PR (diff size, body, labels, author,
   approvals) does not run on `merge_group`. It stays required on the PR head.
   Moving a check from the queue to the PR is fine only if it stays required on
   the PR.

`.github/merge-queue-parity.json` holds the classification:

- `parity`: queue job to its required PR twin and the command both run. A job
  required on both events (Company guards) needs no entry.
- `exemptions`: queue jobs with no PR twin. `kind` is `combined-head` (only the
  combined head can answer: admission, the combined dependency workspace, the
  queue aggregate) or `gap` (a PR job should run it, today it does not). Each has
  a reason, `createdOn` and `expiresOn`, at most 90 days apart.
- `prOnlyInputs` and `prOnlyExemptions`: jobs that read only the PR, the PR job
  that must stay required, and why one still runs in the queue.

`scripts/ci-workflow-topology.test.mjs` (via `scripts/lib/queue-parity.mjs`)
fails a PR that adds a queue-required job without a twin or an exemption, puts
a PR-only job on the queue, leaves a stale entry, or names a shared command a
job does not run. Expiry reads the newest `createdOn` in the file, not the wall
clock, so a verdict depends only on the commit: adding an exemption fails on any
older one that has lapsed. `CALENDAR_DEADLINE_SCAN=1` reads the real clock.

To close a gap, make the PR run the command, move the entry to `parity`, and
delete the exemption. The `gap` list only shrinks: `GAP_BASELINE` in
`scripts/lib/queue-parity.mjs` freezes the queue-only families as of
2026-12-18 (JOV-17595), so a new `gap` exemption fails the topology test and a
closed gap must leave the baseline in the same change. A new queue-required
job needs a PR twin (affected-scoped is fine) from day one. PR twins of the
Ovie typecheck and build and the deterministic Promptfoo and golden eval jobs
run as parity rows of Source Validation's Affected Unit Tests matrix, selected
by `scripts/ci/mq-parity-scope.mjs`. Seeded 2026-11-11 with 7 combined-head jobs, 21 gaps
(including the 14 web unit shards, Lighthouse and the visual snapshot compare)
and 3 PR-only jobs in the queue. PR Fleet Rules left the queue first: it
was never required, and its policy returned no verdict on a synthetic head.
PR Size Guard stays for now: 41 of its 42 queue failures from 2026-11-04 to
2026-11-11 were the combined-tree byte budget, which only the combined head can
answer, and it also reads hold labels at admission. Only its per-member size cap
is PR-only.

## Canonical native configuration

Checked-in source: `.github/rulesets/branch-protection.yml`.

- Backend: `native`
- Ruleset id: `10512119`
- Bypass actors: none
- Required status checks are non-strict on source PRs; the combined head owns
  latest-`main` validation.
- Merge method: `SQUASH`
- Grouping strategy: `HEADGREEN` (live 2026-10-29, Tim-approved): only the group
  head's build gates the merge, so a one-off failure in an intermediate build
  no longer ejects the entries behind it.
- Minimum entries to merge: `1`.
- Minimum entries wait: `0` minutes. A source-green PR forms a group
  immediately instead of waiting for a cohort.
- Maximum entries per merge: `10`. Each entry still builds its own synthetic
  head layered on the entry ahead (one member per group), so per-member lanes
  and member policy are unchanged; up to ten green entries land in one push.
- Maximum entries building concurrently: `4` (live 2026-10-31, JOV-10096;
  re-decided 2026-12-18, JOV-17597). Hosted runner concurrency binds and a
  group runs about 100 jobs, so more speculative builds starve the head group.
  Lower live values remain supported as a reversible capacity brake. Raise the
  file and the live ruleset together.
- Check response timeout: `30` minutes (re-decided 2026-12-18, JOV-17597). It
  must stay at or above the merge_group p95 plus margin: on 2026-12-18 the
  non-cancelled p95 was 16.1 min and the max 19.3 min, so a 15-minute budget
  ejected healthy groups.
- Production health governs deployment and promotion through the existing
  production controls. Native source admission uses the required checks above;
  the retired Auto-Enroll fleet gate does not create a second admission gate.
- Re-read live ruleset `10512119` before claiming these settings are active.
- Signed-commit and non-fast-forward rules: dormant/not applied. The checked-in
  payload intentionally matches live ruleset `10512119`; enabling either is a
  separate reviewed cutover, not an implicit source reapply.

Verify source and live state:

```bash
pnpm ci:merge-queue:check
pnpm ci:merge-queue:verify
gh api repos/JovieInc/Jovie/rulesets/10512119 \
  --jq '{bypass_actors, rules: [.rules[] | select(.type == "merge_queue" or .type == "required_status_checks")]}'
```

`ci:merge-queue:check` (repo YAML only) already runs in `ci-fast`.
`ci:merge-queue:verify` (live ruleset `10512119` via `gh api`) runs in
`.github/workflows/merge-queue-ruleset-verify.yml` on a daily schedule, on
`main` pushes that touch the ruleset/check sources, and on `workflow_dispatch`.
It is not a source `PR Ready` context. Failures notify Slack. Always inspect
differences between checked-in intent and the current live ruleset before any
policy change; a documentation value is not an apply receipt.

Bare local controller/check commands default to `native`, matching the live
repository variable. Unknown backends fail closed. Native enrollment/dequeue
mutations additionally require the dedicated controller authorization, so a
bare local command cannot mutate queue state accidentally.

The repository still has one native queue for `main`; lane separation happens
inside each per-member synthetic head. The trusted changed-path classifier runs
only the selected Web, Mac, iOS, operations/tooling, and shared-contract lanes,
so a fast-only change does not inherit an unrelated PR's slow product lane.

**Ship now:** immediate groups (`min=1`, `wait=0`), up to ten green entries
per merge push, four building concurrently, HEADGREEN, 30-minute check response
budget (build window lowered to four on 2026-10-31; 2026-10-29, Tim-approved: one-off failures in intermediate merge_group
builds were ejecting green PRs, and a size-budget overflow plus a self-hosted
sparse-checkout fault had jammed the queue). Known HEADGREEN risk, accepted by
Tim: lanes are path-selected per member and member policy validates the newest
member, so an earlier member can land on a head build that did not run its own
lanes. Mitigations in code: `merge-group-failure-hold` still holds
deterministic-source failures at any position and any failure of the last queued
entry. A product-test failure at position one on a proven main base writes the
exact-source hold even with successors: those entries inherit the failed tree,
they do not prove it healthy. Intermediate entries retain the HEADGREEN
exception; the queue breaker ignores failed builds of an entry still queued on that
same synthetic commit. A poison PR ahead of others now ejects the entries
behind it one head at a time until it is last, so watch queue breaker trips.
**Re-evaluate when:** the group failure rate stays under 10% and the repo
GITHUB_TOKEN bucket stays healthy for a day. **Then:** keep 8/10; if
merge-group runs selecting the 30/40-minute iOS or Mac lanes start timing out
at the 30-minute response budget (the 2026-09-23 failure mode), raise the
budget in this file and the live ruleset together, watching hosted macOS pickup
(the org shares five hosted macOS slots).

### Tuning log

| When (UTC) | Change | Why |
| --- | --- | --- |
| before 2026-10-12 23:25 | live `max_entries_to_merge` 1 → 5 | batch green entries per push |
| 2026-10-12 23:25 | live `max_entries_to_build` 3 → 6 | queue 38 deep |
| 2026-10-13 02:37 | live `max_entries_to_build` 6 → 8 | throughput |
| 2026-10-13 03:47 | live `max_entries_to_build` 8 → 6 | GITHUB_TOKEN quota storm |
| 2026-10-13 | source synced to live (build 6, merge 5) | keep the daily verify green |
| 2026-10-21 04:47 | live `max_entries_to_build` 6 → 10, `max_entries_to_merge` 5 → 10, `check_response_timeout_minutes` 60 → 20 (Tim-approved) | queue 40 deep at ~5 merges/h; stuck checks held the head for an hour |
| 2026-10-21 | source synced to live (build 10, merge 10, timeout 20) | keep the daily verify green (JOV-8205) |
| 2026-10-29 16:3x | live `grouping_strategy` ALLGREEN → HEADGREEN, `max_entries_to_build` 10 → 8, `max_entries_to_merge` stays 10, check timeout stays 30 (Tim-approved) | one-off failures in intermediate merge_group builds ejected green PRs; size-budget overflow and a self-hosted sparse-checkout fault jammed the queue |
| 2026-10-29 | source synced to live (HEADGREEN, build 8, merge 10, timeout 30; the checked-in 20 had drifted from live 30); failure-hold, queue breaker and native-queue-eval made HEADGREEN-aware | keep the daily verify green; stop attributing intermediate failures to their entry |
| 2026-10-31 08:48 | live `max_entries_to_build` 8 → 4; merge 10, HEADGREEN and timeout 30 unchanged (Tim-approved 2026-10-31) | hosted runner cap (about 60 concurrent jobs) was binding: 8 HEADGREEN groups of about 49 jobs each, 183 runs queued, head group 22 min wall for 10 min of CI; only the head group gates the merge (JOV-10096) |
| 2026-10-31 | source synced to live (build 4); live was lowered first because a lock below live fails preflight, while live below lock is a supported brake | keep the daily verify green |
| 2026-12-09 21:17 – 12-11 23:42 | live edited outside the repo, with no row here: `max_entries_to_build` 4 → 8, `max_entries_to_merge` 10 → 8, `min_entries_to_merge` 1 → 3, wait 0 → 1, `check_response_timeout_minutes` 30 → 15 | unknown; the daily verify went red on 2026-12-11 and stayed red with no owner (JOV-17241, JOV-17242) |
| 2026-12-18 | decided: restore live to the lock (build 4, merge 10, min 1, wait 0, timeout 30) (JOV-17597). Live apply pending a ruleset admin | timeout: merge_group p95 16.1 min, max 19.3 min, so 15 ejected healthy groups. Build: pass rate 22% (28 of 127 decided runs), far below the 85% that would justify a wider window. Min/wait: a group should form as soon as one entry is green |

## Reconciliation and loop prevention

The finishing agent requests GitHub Merge when ready against the exact PR head.
GitHub owns queue membership, combined-head checks, and merge ordering. A
one-shot `gh pr merge --auto --match-head-commit` request is not a queue receipt;
read `mergeQueueEntry` before claiming admission.

Green Enroll appends entries through native admission. Ordinary product PRs stay
FIFO. Verified `compounding` PRs sort ahead on roster sweeps and may use bounded
`jump: true` through the single enroll mutation site (`scripts/lib/compounding-queue-jump.mjs`:
`MAX_JUMPED` 2 per `JUMP_BATCH_S` 3600s, anti-starvation for a young non-compounding
head, main-red revert exempt from the cap). Company-guards pin bumps
(`compounding/ci-pin-*`, `chore(ci): bump company guards pin`) sort ahead of
other compounding PRs, may jump even when the hourly compounding cap is full, and
the lanes backstop dispatches Green Enroll with `compounding_jump` after five
minutes if they stay CLEAN and unqueued. While a green in-flight bump exists,
pull_request pin drift may defer on non-bump heads
(`scripts/company-guards/pin-drift-inflight-grace.mjs`); merge_group still
requires the landed pin. Green Enroll warns and saves a
receipt when a newer entry from another actor is ahead of an older entry.
Shipping SLO deduplicates those receipts by native entry ID and reports
`manual_queue_jumps_per_hour` and the peak hourly count over the last 24 hours.
Any positive count alarms. These counts cover jumps visible to Green Enroll
when it samples the queue.

Ship now: keep HEADGREEN at the approved four concurrent builds and all
admission at the tail. Re-evaluate when there are two clean Shipping SLO cycles.
Then compare merges per hour and cancelled merge-group CI run share against the
pre-change window before proposing another concurrency change.

`drain-pr-queue.sh` remains a guarded manual maintenance tool. Its legacy
source-admission and rebase path has no automatic caller. Hard-gate labels block
the agent finishing request; required GitHub checks govern landing. Pending,
queued, and cancelled checks do not imply a terminal source failure.

- Hosted FX remediation: `rolling-ci-dispatch.yml` consumes completed source-PR
  CI events. The workflow remains disabled, and both
  `FX_HOSTED_REMEDIATION_ENABLED` and `FX_HOSTED_REMEDIATION_CANARY_PR` are
  unset at the 2026-09-24 live readback. Its bounded lane admits modified source
  with immutable ordinary test companions, validates actual behavioral tests
  and coverage, and uses a separate trusted writer to compare-and-swap the
  current PR head. Source landing does not prove activation or a successful
  repair. An accepted webhook is not a repair or merge receipt. Repair findings
  in their source PR and let GitHub rebuild the group.
- Revision failure hold (JOV-5117): a terminal `CI` `merge_group` run maps   `gh-readonly-queue/main/pr-N-*` to PR `N`, then uses the ordered queue/commit   timeline to bind the failed attempt to its exact source head. The trusted   `Merge Queue Green Enroll` controller writes   `jovie-queue-failure-hold/v1` on that source commit before attempting dequeue and   disabling native auto-merge. The Jovie Bot token for that job is not minted with merge-queue write, so `dequeuePullRequest` may return `Resource not accessible by integration`. That denial, and a `not in queue` response, are logged and do not fail the job: GitHub already removes a pull request when its merge_group run fails. The hold status and auto-merge disable still persist. Any other dequeue or auto-merge error fails the job. Every attributable failure (deterministic, retryable product, or unclassified) holds its exact source head after one attempt (JOV-6620; #22280 re-entered twice at a failed head on 2026-10-20 under the old one-retry allowance). The head re-enters only with a new commit or when a person (never a bot) removes `hold` or `queue-poison` from that exact head; that release consumes one `jovie-queue-failure-retry/v1` reservation. jovie-bot lifting `queue-poison` is not a release. An entry with others queued behind it is skipped while a later group can still land it, except at position 1 on main, where every attributable failure holds; when Main Red Eject later removes a failed front entry, it replays the hold for that run first (JOV-18041). Victim rearm never re-enqueues the revision the failure hold names unless another group member owns the failing paths. A structural failure classified as the source's own but not proven against its diff (`structural-source-unproven`) writes no hold; the controller writes `jovie-queue-failure-deferral/v1` on that head instead (TIM-181). Victim rearm and the enroller's ejection re-enroll both skip a deferred head, so it re-enters only with a new commit or when a person enqueues it. `Company Guards` has no hold job of its own: the enroller reads the ejecting run and writes the same hold when a guard step gave a verdict on the head. For `Combined tree size budgets`, that needs a group built on main and an annotation naming the file (JOV-12617). A `transient-infrastructure` failure (runner startup, checkout, setup) says nothing about the source revision: each one gets its own automatic retry, which a person's manual dequeue of that head withdraws. Main movement, elapsed time, labels, production completion,   and generic maintenance do not clear either receipt. A new source SHA has no   old commit status and may enroll after normal source checks. Required checks,   native queue membership, and exact combined-head CI remain authoritative and   unchanged.
- Pre-land CHANGELOG prohibition (JOV-5291 / JOV-5378): GitHub's server merge
  ignores local union drivers, so two Unreleased `CHANGELOG.md` edits in one
  group park the later entry. Implementation PRs never edit `CHANGELOG.md`.
  Source CI rejects the diff (`scripts/lib/pre-land-changelog.mjs` +
  `scripts/version-fanout-guard.mjs`), native admission independently skips any
  legacy candidate that still touches the file, and queued members are drained
  without bypassing CI. Stamp/release heads still serialize against a queued
  CHANGELOG member. User-visible changes earn exactly one What's New bullet
  only after land/runtime proof through the release/UI path. This is a
  classified skip, not an `enroll` product failure (it must not mark the PR
  UNSTABLE).
- Cancellation diagnosis: read the queue timeline's actor and reason, the
  exact combined SHA, and the matching CI run before attributing a dequeue.
  Native supersession, real failed checks, merge conflicts, and bot-driven
  removals are different outcomes. Missing or incomplete run inventory is
  unknown evidence and must not authorize a dequeue.

## Retired admission automation

`merge-queue-autoenroll.yml`, its heartbeat dispatch, and its fleet gate are
retired. Since 2026-09-26, `merge-queue-green-enroll.yml` enqueues
required-green, non-draft, unlabeled-hold PRs on green checks so production
holds never stall merging; required checks on the merge group remain the only
gate. Required-green means `mergeStateStatus` CLEAN, HAS_HOOKS or UNSTABLE
(UNSTABLE only adds a pending or red non-required context, such as a lane
`jovie-execution/*` receipt). `lane-fix-red` is machine admission state, not a
hold-contract label. The Lane Fix Relay removes it with that workflow's
existing GITHUB_TOKEN once the current head is required-green
(`mergeStateStatus` CLEAN, HAS_HOOKS, or UNSTABLE) and the success event's
head sha matches. A red, unknown, dirty, or behind head keeps the label.
Green enroll does not remove the label and will not admit the PR while it
remains. A GITHUB_TOKEN unlabel does not wake enroll, so admission is the
next enroll read: the same success wake if the label is already gone,
otherwise the next push-to-main sweep. Adding the label to a queued PR
dequeues that PR.
An UNKNOWN read right after main moves is
re-read twice before the wake is dropped. For an otherwise eligible,
mergeable `BLOCKED` PR, per-PR wakes read the active `main` requirements and
the exact source SHA's check contexts before each bounded recheck (never on a
sweep). Evidence covers up to five pages of 100 contexts per read. Missing or
repeated pages, a changed total, a non-advancing cursor, a mismatched SHA, or
more than 500 contexts fail closed; the workflow warns at 350 contexts so
operators can investigate before that limit. A required check's latest
failure or pending rerun on any page prevents recheck. Green evidence only
permits re-reading or scheduling a follow-up; `BLOCKED` never authorizes enqueue.
An unchanged head removed from the
queue stays out unless a typed retry/recovery applies, or the removal was
`manual` and a blocking label (`hold`, `queue-poison`, ...) was removed after
it. A head with a merge-group failure hold needs a person's label removal (see
Revision failure hold above); a bot removal does not release it. The enroll and rearm tokens carry `workflows: write` so heads that edit
`.github/workflows` can be enqueued. The Queue-Deferred Release workflow and
its automatic label writer are also retired. Do not re-enable those paths to
finish a PR.

### Hold contract (jovie-hold/v1)

Every stop label (`hold`, `gated`, `incident`, `queue-deferred`) must come with a receipt comment
on the PR that names an owner and a machine-checkable release. The canonical
list is `scripts/lib/admission-hold-labels.mjs`; enroll, dequeue, auto-merge
enable and the merge-group member policy all block on the same set plus the
lanes-owned `queue-poison`, and a parity test fails when a copy drifts:

```
<!-- jovie-hold/v1 {"owner":"agent:<task>","until":"2026-10-12T18:00:00Z","reason":"..."} -->
<!-- jovie-hold/v1 {"owner":"gem-lanes","head":"<40-hex sha>","reason":"waiting for a fix push"} -->
```

`until` is an expiry. `head` releases the hold once the PR head moves off that
SHA. No receipt lasts more than 7 days from its own creation, and a receipt
posted more than an hour before the label's latest labeled event does not
count. Each label is evaluated on its own labeled time. The
`enforce-hold-contract` job in `merge-queue-green-enroll.yml`
(`scripts/hold-contract.mjs`) runs on every reconcile. It removes stop labels that
are ownerless (no valid receipt after 24 h), expired, or released by a head
change, and leaves one comment each time. Prose conditions such as "until
qualification" are not release conditions. The unlabel is done with the
Jovie Bot token, so it wakes enrollment, and required checks still gate the
merge.

`queue-deferred` is a stop label like `hold` (2026-10-13): agents use it to
keep a PR out of the queue, so green enroll and every other copy of the stop
set skip it, and the hold contract governs it (receipt or 24 h release).
`needs-rebase` and `needs-conflict-resolution` are historical machine
annotations, not native admission authority. Actual conflicts, failed
required checks, draft state, and explicit human `hold`, `gated`, or `incident`
labels still block the finishing request. Shared receipt and fleet helpers
remain for their other callers and historical records; their presence does
not make a retired workflow active.

### Update Branch convergence

Update Branch can advance the branch Git ref before the PR database, timeline,
webhook payload, and Actions event base converge. Record and inspect those
planes separately. Accept the API rebase only with exact live-base/head
ancestry and semantic-tree proof.

Use one absolute controller timeout; every `gh`/`git` child gets only the
remaining time and must be killed and reaped before releasing the mutex. If a
proven rebase remains stuck in stale PR metadata long enough to block checks,
make exactly one signed empty child with the same tree and ordinary
fast-forward push it. Never force-push or retry Update Branch. Continue only
after Git ref, REST, GraphQL, and Actions source identities all equal that child.

Secret Scan anchors the range to immutable merge parent1, never the stale event
base or a later live tip. It requires ordered parent1/exact-source identity,
event-base ancestry into parent1, parent1 ancestry into the current base ref,
an exact `merge-tree` reconstruction equal to the event tree, and source/base
TOCTOU rechecks. Behind/diverged sources remain valid; missing proof fails
closed. Checked-in built-in merge attributes are supported; server-only merge
drivers or renormalization differences remain fail-closed.

## Guarded UI fast lane

Small visual-only PRs may use `ui` and `fast` only when the
repo policy classifies them as eligible and the PR includes the required visual
and verification evidence. Auth, billing, DB/migrations, API routes,
entitlements, data writes, security/CSP, infra, routing, package manifests, CI,
and broad refactors fail closed out of this lane. The policy lives in
`scripts/lib/merge-queue-guard.mjs`.

## Source landing and production

The Auto-Enroll isolated UI/docs exception is retired with that controller.
Finishing agents request native Merge when ready after exact-head checks and
human holds are verified. GitHub validates the current combined head before
merging. Existing production health, deployment, budget, and promotion controls
retain their own authority. A native source merge does not prove deployment,
runtime behavior, or Summer commissioning.

## Monitoring and troubleshooting

- **Main stall guard (JOV-INV-051):** When the native merge queue is non-empty,
  `main` must advance (a merge lands) at least once every **60 minutes**. The
  `Merge Queue Stall Guard` workflow fails red on breach; `automation-liveness`
  fails the heartbeat job on the same `github:jovie:merge-queue-progress`
  budget; `scripts/lanes/throughput_sentinel.py` alarms
  `throughput-queue-no-merge` on the same condition. Registry:
  `canon/automation-registry.jsonl` (`maxSilenceMinutes: 60`).
- **Fleet runner yield (JOV-17135):** While any `merge_group` run is queued or
  in progress, non-required fleet workflows listed in
  `.github/fleet-merge-queue-yield.json` defer their jobs via
  `.github/actions/merge-queue-runner-yield`. Set repository variable
  `FLEET_YIELD_TO_MERGE_QUEUE=false` to disable yield fleet-wide. Merge Queue
  Green Enroll and every required PR check stay subscribed; nothing skips
  `merge_group` CI.
- Queue state: GitHub's repository merge queue UI or
  `node scripts/merge-queue-backend.mjs list-state` with authenticated `gh`.
- PR not entering: inspect the exact-head Merge when ready request, current
  draft/mergeability state, hard-gate labels, and required GitHub checks.
- Combined head red: repair the source PR and let GitHub rebuild the queue
  group. Inspect `jovie-queue-failure-hold/v1` on the exact source commit; do
  not force a held combined head through production.
- Recurrence: `node scripts/promotion-loss-metrics.mjs --since 24h` reports
  merge-group attempts per merge plus deterministic same-head recurrence.
- Emergency response: inspect the native ruleset and exact queue entry,
  repair the source or required check, and prove a fresh native canary.
- Groups stuck in AWAITING_CHECKS with a CI run named
  `.github/workflows/ci.yml`, zero jobs and event `push` on the
  `gh-readonly-queue/*` ref: GitHub could not load ci.yml, so no merge_group
  check reports. Known causes include a workflow exceeding the 500 KB file
  limit and an interpolated `run:` script whose
  `format()` expression exceeds GitHub's 21,000-character limit (2026-10-20,
  #21826). `node scripts/workflow-expression-budget.mjs --ref HEAD --merge-with
  origin/main` reproduces it. Source Validation runs that check on the head and
  its merge with main. In the queue, PR Size Guard's `Workflow Load Guard` job
  ("Require combined-head workflows to load") fails only for the group that
  introduced it; a group stacked on an already broken base passes. The failure
  hold then records `jovie-queue-failure-hold/v1` on the exact source head and
  reports `PR Ready` failed on the synthetic group head, so the queue ejects it
  at once. The ruleset's 30-minute check response timeout remains the backstop
  for any other cause.

## Queue freeze (queue-watch runbook)

Merge Queue Green Enroll is the sole queue writer, so one repository variable
freezes admission:

- Freeze: `gh variable set QUEUE_FREEZE --body 1 -R JovieInc/Jovie`
- Lift: `gh variable set QUEUE_FREEZE --body 0 -R JovieInc/Jovie`

While `QUEUE_FREEZE=1`, green enroll's `enroll` and `rearm-green-victims` jobs
and the manual Auto-Ready Agent Drafts `auto-ready` job are skipped. Failure
holds, the hold contract and held-PR dequeues keep running. PRs already in
the queue keep landing, so dequeue any that must stop. The variable does not
disarm native auto-merge: a PR armed before the flip (by an agent's
`gh pr merge --auto` or any remaining writer) is still enqueued by GitHub
when it turns green. Disarm those with `gh pr merge N --disable-auto -R
JovieInc/Jovie`. After flipping the variable, also run
`gh pr list -R JovieInc/Jovie --state open --limit 200 --json number,autoMergeRequest --jq '.[] | select(.autoMergeRequest) | .number'`
and disarm every PR it prints. `scripts/merge-queue-green-enroll.test.mjs` fails if a job
that can enqueue or arm lacks the guard.

Circuit-breaker dequeues: when a storm forces PRs out of the queue, mark each
one so green enroll restores it after the lift instead of a hand restore:

```sh
gh api graphql -f query='mutation($id:ID!){dequeuePullRequest(input:{id:$id}){clientMutationId}}' \
  -f id="$(gh pr view N --json id --jq .id -R JovieInc/Jovie)" &&
  gh pr edit N --add-label queue-breaker -R JovieInc/Jovie
```

Once `QUEUE_FREEZE` is back to 0, green enroll's next sweep (any landing on
main) or a dispatch re-admits a `queue-breaker` PR whose manual removal left
the head unchanged, while it is still green and carries no hold label or
failure hold. Immediately before enqueue it revalidates that state and consumes
the marker as a one-shot authorization. If the marker cannot be consumed, the
state changes, or enqueue then fails, the PR stays out and must be marked again
before another restore attempt. A manual dequeue without the marker, or a
`failed_checks` removal, is never re-admitted this way.

The marker must be added after a successful dequeue, as the `&&` sequence
above enforces. Green enroll binds that label event to the latest removal, so
a failed/interrupted dequeue or an older marker cannot authorize a later one.
If the head changes after the marked removal, normal admission handles the new
revision and clears the stale marker after enqueue.

For breaker dequeues that were not marked first, restore the snapshot
directly, or release each PR with `hold` then unhold. Green enroll does not
otherwise re-admit a manually dequeued, unchanged head.

To admit one PR without a roster sweep, dispatch green enroll with
`gh workflow run merge-queue-green-enroll.yml -f pr_number=N -R JovieInc/Jovie`.

## Signed commits

Commit signing remains an audit signal, but live ruleset `10512119` does not
currently require signatures. Keep agent signing enabled where supported and
use `commit-signature-check` on `main`; do not claim this as an admission gate
until an explicit ruleset cutover is verified against native squash commits.

## Auto-merge only on main-based PRs

Auto-merge and enqueue belong only on a PR whose base is `main`. A stacked
child armed against its parent branch merges into that branch, and the work
never ships. Two layers enforce it: `assertEnrollCandidate` in
`scripts/merge-queue-backend.mjs` refuses a non-main base (this covers green
enroll and `drain-pr-queue.sh`), and the `Auto-Merge Base Guard` workflow
disables auto-merge the moment it is enabled on a non-main base (covers a
person or agent arming auto-merge by hand). When a parent merges,
`Unstack Merged Parent` retargets its children to `main`, rebases them without
the parent's squash-merged commits, then dispatches green enroll's per-PR path
for it, so admission (green head, holds, draft) stays in the single queue
writer. `QUEUE_FREEZE=1` stops that dispatch; the retarget and rebase still run.

GitHub refuses to enqueue a PR that belongs to one of its native stacks. `pr:open --stack-on` creates that link so every layer is checked at the same time.
When the root is green and unheld, green enroll removes the link and enqueues
that root alone (JOV-17568).
Green enroll never enqueues or unlinks a PR whose body has
`<!-- jovie-auto-ready: park -->`, draft or not. It logs `held: park-marker`.

## Runner pool variables

The cheap required `PR Ready` job and (temporarily) Merge Queue Green Enroll read
optional pool overrides from repo variables. Unset means hosted defaults. Values
are JSON.

**Shipping custody is pinned hosted** (`ubuntu-24.04`): Lane Fix Relay control
jobs, PR Fleet Rules, PR targets main on pull_request events, merge-group dead
run sweep, and Summer PR no-stall **ignore** `RUNNER_CONTROL_PLANE` so Gem
outages cannot stall labels or policy gates. See
[`docs/operations/SHIPPING_CLOUD_CUSTODY.md`](../docs/operations/SHIPPING_CLOUD_CUSTODY.md).

- `RUNNER_CONTROL_PLANE`: **Merge Queue Green Enroll only** (until enroll jobs
  are pinned hosted). Gem: `["self-hosted","Linux","X64","jovie-fixed"]`. Does
  not move relay/fleet/base-guard off hosted.
- `MERGE_GATE_POOL=fixed`: optional `jovie-fixed` for merge_group gates (CI, PR
  Size Guard, PR targets main on merge_group).
- `RUNNER_READY`: the `PR Ready` job in Source Validation.

- `RUNNER_SOURCE_VALIDATION`: the six Source Validation jobs except `PR Ready`. Fork PRs always stay on their hosted label. Gem has 5 slots (one job each) against Source Validation's ~26 average concurrent hosted jobs, so only flip this for a measured subset; compare per-job time before and after.

Auto-Ready Drafts fleet controllers stay hosted to preserve their verified `gh` CLI contract.

Fork PR Gate stays hosted: it handles untrusted fork events and must not run on persistent runners.
Flip: `gh variable set RUNNER_CONTROL_PLANE --body '["self-hosted","Linux","X64","jovie-fixed"]'`; revert: `gh variable delete RUNNER_CONTROL_PLANE`.

### Security fast-track lane

JOV-17523 (Tim, 2026-12-18): "these security updates, especially the ones from
OpenAI, get fast tracked... They should always have their own lane in CI and be
able to jump to front of the queue", and "if it's a high severity security
patch, it shouldn't sit in the queue."

- **Membership.** `Security PR Lane` (`.github/workflows/security-pr-lane.yml`)
  labels Dependabot, Codex Security (`[Codex Security]`, `codex-security/*`),
  `fix(security)` and GHSA-citing PRs `security-fast-track` plus
  `security-severity:<critical|high|medium|low>`. Dependabot severity is the
  highest open alert the PR fixes (cited GHSA, or its package bumped to at least
  the first patched version); with no open alert it is `low`. Codex Security
  defaults to `high`, other sources to `medium`. Severity only rises; a person
  may raise it by hand. The bare `security` label stays a promotion hold.
- **Queue.** High and critical sort first on roster sweeps and admit with
  `jump: true` through the single enroll site
  (`scripts/lib/compounding-queue-jump.mjs`, policy in
  `scripts/lib/security-fast-track.mjs`). They ignore the hourly compounding
  cap and the young-head anti-starvation window. An already-queued one moves to
  the front once, never past another security jump, so two security PRs cannot
  ping-pong. Medium and low keep tail admission. Hold labels, drafts, a moved
  head, and every required check on the merge group still apply.
- **CI.** Source Validation and merge-group CI concurrency are keyed per PR and
  per head, so a security PR never waits on another PR's concurrency slot. The
  jump puts its merge group at the head of the queue, so its checks run first.
- **Ratchet.** The `Security fast-track SLA` job in Merge Queue Stall Guard runs
  on the stall guard's existing tick (one GraphQL read). It fails when a high or
  critical PR stays green and unmerged for more than 60 minutes, and opens the
  `security-fast-track-sla` remediation issue.

### Marketing priority

Apply `priority:marketing` to a marketing-page PR and its ready Linear issue.
Green Enroll considers labeled PRs first in reconciliation and appends them to
the queue. The label never clears a hold or substitutes for current-head checks.

Symphony admits ready labeled Backlog issues through the existing bounded
priority replacement and protects them from low-priority displacement. Signed
Summer portfolio ranks and explicit Linear Urgent remain ahead; marketing
precedes other eligible work. Removing the label restores ordinary ordering.
The mesh board still orders stuck-PR repairs before detector issues and goals;
it does not interpret arbitrary task text as a priority grant. Existing admission
timestamps and Green Enroll decision receipts measure the effect.
