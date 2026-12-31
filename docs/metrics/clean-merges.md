# Clean merges per hour

A merged PR counts as clean only when both hold:

1. A post-merge review of its merge commit, by a model family other than the
   builder's, finds no real issue. Until Feb 1 the reviewer must also be a
   non-Grok family. For Grok-built PRs the reviewer is Capy on a non-Grok
   model.
2. It is not reverted, and no **confirmed** fix-forward repair targets it within
   72 hours (see below). Advisory **possible** links do not block clean.

A merge younger than 72 hours is **pending** (with `maturesAt`), even when a
qualifying post-merge APPROVE exists.

**Rates:** `reviewed` counts merges with a qualifying post-merge review only
(not “comments fetched”). `reviewCoverage` is `reviewed / matured`. Window
`cleanRate` is `clean / reviewed` and stays **`null`** with `cleanRateReason`
when there are no qualifying reviews (`no-post-merge-reviews`) or coverage is
too low to represent the window (`review-coverage-too-low`: fewer than 25
reviewed merges and under 5% matured coverage). Always read `reviewed` and
`matured` beside `cleanRate`. Targeted review **samples** (for example a seeded
random subset) are reported separately with their own interval and rate, not
folded into the window rollup.

Post-merge reviews count only from known non-builder model families (not Grok /
unknown models). Unreviewed mature merges are unverified. They do not count as
clean. The 10 unknown-spot-check PRs in the Dec 24–28 cohort had **no**
post-merge review on GitHub (issue comments, PR reviews, or review comments)—only
`@capy review` triggers—so low review coverage reflects missing reviews, not a
parser blind spot. Optimizing merges/hour must not hide a falling clean rate.

## Fix-forward evidence

`findFixForwards` links a later fix/revert merge to an origin only when repair
language names that PR, not a bare `#n` in a failure inventory.

| Strength | Counts as | Signals (later PR subject/body) |
| --- | --- | --- |
| **confirmed** | `knownNotClean` | `revert` + `#origin`; `Follow-up to JovieInc/Jovie#n`; `Before: Jovie#n …`; `failed since #n`; `fixes … #n`; `same … as #n`; `carries … #n`; `price table from #n`; `Since #n`; targeted `pr-open-target` |
| **possible** | `possibleNotClean` (advisory) | `#n added …` in a drift/rescue narrative; packaging/signup script skip notes tied to `#n` |
| **(none)** | ignored | Bare `#n` in merge messages only; JOV release-note bullets that mention `#n` without a repair verb |

**Official linkage uses GitHub PR bodies** on every fix/revert candidate in the
git window (`loadGithubPrBodies` before `findFixForwards`). Merge-commit text
alone is diagnostic only (`evidenceMode: merge-message`). When a later fix merge
message cites an origin but that fix PR’s body was not loaded (rate limit, auth,
or missing row), the origin stays **`unverified`** with reason
`fix-forward-evidence-unavailable`—never counted clean and not treated as “no
repair.” After a **confirmed** or **possible** link from another later fix with
a loaded body, remaining body gaps on other fix PRs do not block classification.

## Existing flow

This metric builds on:

- `scripts/review-escapes.mjs` for post-merge fix/revert linkage
- JOV-18433 builder metadata (`Builder-family`)
- Capy review receipts (`docs/agents/capy-review.md`)
- Existing post-merge retrospective comments that name the squash commit

`.github/workflows/clean-merges-on-merge.yml` runs on every push to `main`,
records a verdict per merged PR, and emits merges/hour plus reviewed / clean /
unreviewed / fetch-failed counts for 24h and 7d. Comment loads use the full 7d
report window (not the 72h maturity gate). Shipping SLO runs the same report daily and can publish
`docs/metrics/clean-merges-latest.json` through the existing snapshot PR.

## Capy trigger

`@capy review` starts a review only from a connected Capy org member. A
machine identity comment does not start Capy. This job never posts
`@capy review` and never spends review credits. Missing reviews stay
unverified.
