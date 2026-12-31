# Clean merges per hour

A merged PR counts as clean only when both hold:

1. A post-merge review of its merge commit, by a model family other than the
   builder's, finds no real issue. Until Feb 1 the reviewer must also be a
   non-Grok family. For Grok-built PRs the reviewer is Capy on a non-Grok
   model.
2. It is not reverted, and no fix-forward PR references it within 72 hours.

A merge younger than 72 hours is **pending** (with `maturesAt`), even when a
qualifying post-merge APPROVE exists. **Clean rate** uses matured merges in the
denominator only; a rolling 24h window usually has zero clean merges.

Post-merge reviews count only from known non-builder model families (not Grok /
unknown models). Unreviewed mature merges are unverified. They do not count as
clean. Optimizing
merges/hour must not hide a falling clean rate.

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
