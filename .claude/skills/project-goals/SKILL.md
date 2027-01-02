---
name: project-goals
description: Use when prioritizing work or trimming scope against Jovie outcomes (cash, signups, checkouts, then lead time).
---

# project-goals

Judgment only. Release mechanics, PR flow, and merge gates are enforced elsewhere.

## North star

Jovie stays **default alive**: the product earns trust, collects cash, completes signups and checkouts, and ships improvements without drowning agents or humans in process.

## Rank outcomes (in order)

1. **Cash collected** — paid conversions and retained revenue; no dark patterns or broken checkout to “optimize” a funnel metric.
2. **Signup completions** — a real account ready to use, not a hollow lead.
3. **Successful checkouts** — test-mode and staging proofs count; production charges follow release rings and Tim’s rules.
4. **Shipping lead time** — small, green PRs through the merge queue beat large perfect drafts. Park only when explicitly asked.

Daily cash, signup, and checkout rollups beside issue-to-live time: [JOV-18427](https://linear.app/jovie/issue/JOV-18427).

## How to decide scope

- **Launch and core paths ship live** — onboarding, dashboard, public profile, checkout, auth. Polish queues behind green CI, not behind endless review.
- **Kill or narrow** work that does not move the four outcomes above or reduce incident load on those paths.
- **Prefer mechanical enforcement** for repeat mistakes (lint, test, invariant). Add prose only for judgment (`scripts/anti-slop/prose-ratchet.mjs`).
- **Included capacity only** — no paid runners, credit top-ups, or cap raises as part of “getting it done.”

## Anti-patterns

- Optimizing internal agent ergonomics while signup, checkout, or billing regressions are open.
- Broad refactors on critical paths without a falsifiable user or revenue hypothesis.
- Blocking merge on advisory AI review; required checks are the gate ([docs/REVIEW_BAR.md](../../docs/REVIEW_BAR.md)).

## Output

One sentence on which outcome you optimized, what you intentionally did not do, and how you will verify (tests, canary, or metric from JOV-18427 when available).