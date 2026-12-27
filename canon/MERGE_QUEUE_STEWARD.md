# Merge Queue Steward Playbook

Status: Canon
Inherits: [`ENGINEERING.md`](./ENGINEERING.md)
Owner: Summer
Last updated: 2026-12-18
Source: merge-queue steward session 2026-10-31 (gbrain `ops/merge-queue-steward-2026-10-31`)

The merge queue is Jovie's shipping bottleneck when merge groups fail, not when CI is slow.
On 2026-10-31, time in the queue was p50 61 min and p95 590 min, against PR CI at p50 15 min,
and 77% of merge-group runner-minutes went to failed or cancelled groups. Removing failure
classes took group success from 39% to 90% and merges from 4.0 to 10.5 per hour without
weakening a single check. This playbook is how any agent, or the ejector, keeps it there.

Mechanics (rulesets, hold contract, tuning log) live in [`.github/MERGE_QUEUE.md`](../.github/MERGE_QUEUE.md).
This file owns the steward's decisions.

## Targets

| Metric | Target | How it is measured |
|---|---|---|
| Merge-group CI success | >= 80% of the last 16 completed `CI` merge_group runs, cancelled excluded | `gh run list --event merge_group --workflow CI --limit 40` |
| Merges | >= 8 per hour | `gh pr list --state merged --search "merged:<from>..<to> base:main"` (plain `--state merged` undercounts) |
| Queue head | never stuck > 45 min | GraphQL `mergeQueue.entries` position 1 |
| Ruleset parity | Merge Queue Ruleset Verify green on its latest `main` run; a red run is a steward page, not backlog | `gh run list --workflow merge-queue-ruleset-verify.yml --limit 1` |

### Split measures (JOV-17606)

Under HEADGREEN a failed workflow is not a failed PR, so never quote one number for "the queue failed".
`docs/metrics/merge-queue-speed-latest.json` carries a `split` block, and its digest rides the slo
block to Summer and Ovie. It keeps these apart: failed merge-group workflows, failed ruleset-required
gates, actual ejections by GitHub's removal reason (merges excluded), invalidated speculative work
(job-minutes on cancelled groups) and failure signatures (a lower and upper bound, not a diagnosis).
It also carries time to land from first and from final admission, green-to-queue latency, merges per
hour over 6 h, 24 h, 7 d and backlogged time, and the north star: **verified merges per 1,000
merge-group runner-minutes**, read with time to land and escaped regressions. Any measure whose
evidence is incomplete is `null`, never zero. Measurement only: nothing reads it as a gate.

`max_entries_to_build` stays at 4. The binding limit is hosted runner concurrency (about 60 jobs;
a group runs about 47). Raising it starves groups. It is not a tuning knob (#24003).

## Invariants

1. **Never jump the queue yourself.** Re-enqueue only at the back. Bounded automatic jumps are
   allowed only for verified `compounding` PRs through Green Enroll (`jump: true` under
   `scripts/lib/compounding-queue-jump.mjs` caps). Reverts of a named culprit (see
   [Revert first](#revert-first)) carry `compounding` + `main-red-revert` and use that path.
2. **Dequeue only a proven culprit.** Proof means a reproduction: the failing signal passes on
   `origin/main` and fails on `origin/main` plus the candidate PR, in a scratch worktree. Log
   similarity is not proof.
3. **Every dequeue gets a comment** with the failing signal, the run IDs, the two-sided
   reproduction and the fix or hand-back.
4. **A signal that also failed in a group without the PR is not that PR's culprit.** Treat it
   as a flake or base-branch class: re-enqueue the PR at the back and fix the signal.
5. **Owner boundaries hold.** If a culprit belongs to another agent's lane, comment and stop.

## Revert first

When main is red and a culprit commit is named, restore the last good state first and diagnose
after. On 2026-09-21 a Dependabot bump of the Vercel CLI froze production for 5 days and 573
commits while six stacked defects were fixed forward one at a time; on 2026-10-31 and 2026-11-10 the
forward fix queued behind the stall it was fixing. A revert is minutes.

1. **A named culprit gets a revert PR within 15 minutes, automatically.** A culprit is named when
   Main Health's first red push run is exactly one commit on top of its last green run
   (`scripts/lanes/revert_first.py`), or when the merge-group ejector attributes it
   (`scripts/lib/main-red-eject.mjs`). `main-red-eject.yml` opens it under the Jovie Bot
   (`scripts/main_health_revert.py` for Main Health, `scripts/main-red-eject.mjs` for merge groups),
   labeled `compounding` and `main-red-revert` so Green Enroll jumps it to the head of the queue once its
   checks pass, and the original change is re-landed as a repair PR once the revert merges.
2. **A forward fix replaces the revert only if it lands first.** An open fix PR never holds the revert
   back. When the fix lands and main is green again, the revert is closed as superseded.
3. **Dependency bumps are always reverted, never debugged in place.** Dependabot or Renovate bumps
   the pin again later, against a green main.
4. **No culprit, no revert.** A red on an unchanged commit (a test that expired by the clock, a tool
   or environment break) has nothing to revert; it goes to the remediation intake and a fix lane.
5. **Every incident record states when the revert opened, or why no culprit existed**
   (`revert_opened` in [`docs/postmortems/TEMPLATE.md`](../docs/postmortems/TEMPLATE.md)).

A revert is never reverted again, and one revert per culprit is in flight at a time.

## Culprit triage (within 15 minutes of a group failure)

1. List the failed jobs of the group run. Aggregators (`ci-fast`, `Product Lane Receipt`,
   `PR Ready`) only repeat a lower failure; read `ci-fast (remaining)` or the failing shard.
   A merge group runs these summaries as steps of `PR Ready`; a red
   `Combine lanes coverage and enforce all module floors` step there is a real failure.
2. Extract the failing signal: test file and line, structural command number, guard id.
   Error-path log lines from tests that mock failures (for example
   `Request failed due to a temporary server issue` from mocked `global.fetch`) are not signals.
3. Bracket the culprit: list every group that hit the same signal. The first group to include
   a PR, and every group after it, failing on the signal points at that PR. A failing group that
   does not contain the PR clears it (invariant 4).
4. Reproduce both sides (invariant 2). Run heavy suites on gem with the repo-pinned Node on
   `PATH`. macOS `/tmp` is a symlink and breaks path-safety tests on old branches.
5. Decide:
   - Culprit, fix clear: dequeue, comment, push the fix to the PR branch (`pnpm preflight:changed`
     first, never `--no-verify`), and let the ejector re-enroll it once green.
   - Culprit, fix unclear or another owner's lane: dequeue (unless owner-reserved), comment, hand back.
   - Not a culprit: re-enqueue at the back with a comment and open a fix for the signal.

## Failure class to guard

Every culprit or flake is a class until a guard makes it impossible to reach the queue again.

| Class | Guard home | Example (2026-10-31) |
|---|---|---|
| Main-dependent drift (baseline, census, ratchet, registry) | Every baseline declares its semantic in one `@queue-drift-baseline` comment line in the code that reads it; `scripts/lib/queue-drift-guards.mjs` derives the registry (no central list). Use `scripts/lib/shrink-only-baseline.mjs` (growth fails, a shrink passes, `node scripts/baselines-tighten.mjs` lowers it later) or one entry per file | 2026-11: design-noise, marketing invariants, offer and stat claims (baseline class: 94 of 322 failed groups in 7 days) |
| PR-level check that only ran in the queue | Move the check onto the PR (path-scoped) | #24057 runs the staged-release proof on PRs that change a release test |
| Pre-push parity gap | `scripts/lib/source-validation-manifest.mjs`, run by pre-push | #24046 |
| Failing test identity lost in a structural annotation | `scripts/lib/ci-failure-excerpts.mjs` prioritizes the failing test and its location over assertion and passing-test lines | JOV-17179: Node spec output obscured the failing test in repeated merge-group attempts |
| Load-sensitive timeout | Per-test timeout or cheaper fixture, assertions unchanged | #24077 (ci-fast-lanes Mac discovery) |
| Async UI assertion races | Wait for the asserted observable state itself; a related DOM node can appear before a passive effect finishes | Promo download alert can render before focus returns to the rejected field (TIM-185) |
| Staged bundle reads an unshipped file | Self-contained test or `RELEASE_EXTRAS` | #23706 fix 048709a4 |
| Queue controller crashes on an audit write before its queue action | Incidents and fix intakes are Linear issues (`scripts/lib/main-red-records.mjs`) and best-effort in `scripts/main-red-eject.mjs`: a lost incident annotates `::error::incident-unrecorded`, and the run fails at exit only when nothing was recorded; the dequeue still runs | 2026-12-22: Issues disabled (HTTP 410) crashed every stuck-head wake for 30 min while #29455 poisoned every group behind it |
| Structural Node assertion inherited from an earlier tree | First-failure hold requires one Node test frame whose failing line is added by the identical test-file patch in the exact source PR and its synthetic group; an unproven base, ambiguous frame, or missing diff does not authorize mutation | TIM-183: inherited `pre-push-gate.test.mjs` failure on Jovie#28560 |

A new class needs, in one PR: the guard, a test that fails without it, and a row in this table.
Check first whether a `@queue-drift-baseline` declaration already covers the signal
(`node scripts/lib/queue-drift-guards.mjs --list`). `node scripts/lib/queue-drift-guards.mjs --check`
fails when a tracked baseline file has no declaration; Affected Unit Tests runs it on every PR that
touches a baseline or a declaration, so the gap fails the PR, not the merge group. Baselines declared
`exact-match` or `unreviewed` can still fail a combined head:
migrate one when it shows up in a failed group. There is no pre-enroll drift precheck; combine
safety comes from the baseline semantic, not from re-running guards before enrollment.

## Automation

What the machines already do, so the steward does not repeat it:

- `merge-group-failure-hold` classifies each failed group (`deterministic-source`,
  `retryable-product`, `transient-infrastructure`, `base-branch`, `unclassified`), holds
  culprits, retries bounded infrastructure failures once, and uses ahead-run attribution.
  For structural Node assertions, a matched diff is a first-failure proof for this
  narrow automated path. Otherwise investigate and reproduce; do not hold the
  front PR based on a structural step name or repeat count.
- `main-red-eject` reverts a named culprit (Main Health or merge groups) and dequeues a failing head
  when main is green; victim re-arm and green-head
  re-enrollment put non-culprits back. It and the lanes repeat breaker defer
  structural shard failures to the exact-head hold rather than independently
  dequeuing a potentially innocent entry. If the hold token cannot dequeue, it
  leaves a bot-authored proof on the exact synthetic SHA, bound to the source
  SHA and failed run. Main Red Eject can consume that proof on its next wake
  only while the same entry, source and synthetic SHA are still at the front.
- Shrink-only baselines pass when debt is removed, so a fix never needs a baseline edit to stay
  green in a group. Nothing lowers them automatically yet: run `node scripts/baselines-tighten.mjs`
  when a check prints a "baseline can be tightened" notice.

Still on the steward until automated: two-sided reproduction, fixing the culprit, and writing
the new guard.

Lane Fix Relay owns stale `lane-fix-red` cleanup. It uses the read app for evidence
and the existing workflow token for label DELETE. A fresh open, same-repo revision
must match the green evidence and its label episode; live head holds and unreadable
evidence stay blocking. If the roster state is lagging, Relay requires the complete
exact-head check rollup (up to five 100-context pages). Look for the target's
`stale-label-decision` reason and subsequent enrollment-wake receipt. At the
roster limit, `stale-label-roster` means older PRs may not have been seen at all.
Green Enroll cannot clear the label.

## Changelog

- 2026-10-31: created from the merge-queue steward session (Summer owns).
- 2026-11-11: revert first, diagnose second (audit finding 3); invariant 1 excepts culprit reverts.
- 2026-12-18: ruleset parity is a steward target; live drifted for a week with the verify red and unowned (JOV-17597).
- 2026-12-19: split queue measures and the verified-merges-per-1,000-runner-minutes north star (JOV-17606).
