# PR-to-land baseline: December 18, 2026

For Fleet and stage owners evaluating JOV-17306. This is the fixed pre-change
anchor reported at 22:09 UTC, not a live result or a ratchet input.

- **A · Push to all required checks green:** p50 761 s; p90 8,750 s.
  Target: p50 under 120 s.
- **B · All required checks green to native enqueue:** p50 37 s; p90 572 s.
  Target: under 2 s.
- **C · Native enqueue to merge:** p50 2,516 s; p90 8,232 s.
  Target: about 300 s. Background signal: successful `ci.yml` merge-group runs
  took 594 s at p50 and 788 s at p90. The last 24 hours had 22 green,
  35 failed, and 42 cancelled runs.
- **D · Merges per hour:** at least 46 merges in 24 hours (about 1.9/hour).
  Goal 1's trailing-hour floor was at least 8 merges/hour.

The founder's GitHub CLI sample selected 30 PRs merged in the previous 48 hours
and `ci.yml` merge-group runs in the previous 24 hours. The observations, query
parameters and stage-specific sample counts were not supplied. Do not infer
that all 30 PRs contributed to B or C, or compare the anchor to a different
cohort as a measured improvement.

## Live measurements

The existing Shipping SLO workflow publishes
[`merge-queue-speed-latest.json`](merge-queue-speed-latest.json).
`mainMergeThroughput` measures unique PR merges into `main` from GitHub
`mergedAt`, not pushes or commits. The 24 hourly buckets are open on the left
and closed on the right, including zero-merge hours after inventory
reconciliation. `merged1h` drives the advisory floor signal. Missing or
conflicting inventory gives a missing-data annotation, not a breach or a zero.
Use `generatedAt` and the run/attempt collection ID to check freshness.

`mergeGroupCiSeconds` reports latest successful `ci.yml` attempt start to
workflow update. Its sample size excludes successful runs missing a usable
clock. Read it alongside workflow outcomes and unfinished counts, not as
enqueue-to-merge latency. A cancelled workflow does not prove its queue entry
was ejected or superseded.

`sourcePushEvidence` is a bounded sample of ordinary GitHub Repository
Activity pushes, not Stage A latency. It joins the exact landed source SHA
and same-repository ref to a source-validation run. Branch creation, force
push, repeated SHA, missing receipt and ambiguous ordering do not qualify.
The sample uses up to ten reads from the collector's existing API budget.
`matched`, `unknown`, `sampled` and `excludedCrossRepo` describe coverage,
and `completeInventory` describes the merged-PR cohort, not the Activity feed.
An incomplete merged-PR read gives no verdict or count for unknown heads.

The `split` block (JOV-17606) adds `greenToQueueSeconds`, measured from the
latest completion of every ruleset-required context on the PR head to the
last native ADD. It is a measured proxy for B, not the exact first all-required
green. `timeToLand.fromFinalAdmissionSeconds` measures the last ADD to
`mergedAt`. See `canon/MERGE_QUEUE_STEWARD.md` for the other split measures.

Exact A, B and C still require the first all-required green under the policy
in force at that time and the native queue exit bound to the same entry.
`firstAllRequiredGreenAt` remains null. Existing PR CI wall-time and PR
timeline wait fields are diagnostics, not substitutes.
