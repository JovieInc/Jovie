---
paths: ["**/*"]
---

# Engineering standard (JOV-17157)

Positive constraints agents load **before the first generated line**. Human canon: [`canon/ENGINEERING.md`](../../canon/ENGINEERING.md). Delivery mechanics: [`docs/PR_FLOW.md`](../../docs/PR_FLOW.md).

## Generate it this way

- **Correctness before cleverness.** Ship the smallest change that removes the bottleneck with a verification command or production receipt.
- **Fix every layer.** When behavior is wrong, fix the generator (code), the architecture that allowed it, the process/review that missed it, and the invariant that should have caught it — not only a guard at one layer. [JOV-16988](https://linear.app/jovie/issue/JOV-16988).
- **First-attempt compliance.** Load this shard plus task-scoped rules; the first draft should pass CI and shard invariants without a correction pass.
- **Shared-code bar.** `apps/web/lib/`, `scripts/`, `packages/`, and UI primitives other routes copy (`packages/ui/`, shared `apps/web/components/`) get the highest scrutiny: no new type escapes, suppressions, or “temporary” shortcuts without deliberate debt disclosure (below).
- **Ratchets only tighten.** One-way baselines under `scripts/invariants/`, `scripts/test-quality/`, `scripts/lib/*ratchet*`, and web route/serverless guards never grow in a PR; pay down debt, then run the guard’s `--write` / tighten script to lock the lower floor.
- **Hermetic tests.** No live network, real wall clock, or shared temp state in gated tests ([`hermetic-ci.md`](hermetic-ci.md)).

## Deliberate tech debt (never invisible)

Debt may be **conscious and tracked**, not silent. In an all-AI company, untracked debt slows the whole company, not only one app.

When a pull request **introduces** a type-safety escape or suppression in a shared-code path (see `scripts/deliberate-tech-debt-gate.mjs`), the PR must carry **all** of:

| Requirement | How |
|-------------|-----|
| `tech-debt` label | Apply on the GitHub PR (create the label in repo settings if missing — Tim-only if automation cannot). |
| Linear issue | A `JOV-####` id in the body (`tech-debt-linear: JOV-####`). |
| Payoff date | `tech-debt-payoff: YYYY-MM-DD` in the PR body (or an updated row in [`docs/TECH_DEBT_TRACKER.md`](../../docs/TECH_DEBT_TRACKER.md) in the same PR). |

Suppressions without that contract fail `deliberate-tech-debt-gate` at source validation time.

## Critical-path paydown loop

Company paydown is **not** “every agent fixes debt in files it touches.”

- **Summer / `gem:waste-loop`** owns continuous tech-debt **observe and prioritize** (`canon/automation-registry.jsonl`, `ops/registry/waste.json`). Agents do not reimplement that loop.
- **New gates launch as ratchets** plus **one paydown job** for existing violations ([`canon/ENGINEERING.md` § Launch new checks as a ratchet](../../canon/ENGINEERING.md)).
- **Agent standing work:** when you shrink grandfathered debt (smaller baseline, fewer escapes, lighter serverless traces), land the behavior fix and tighten the baseline in the **same PR**. File or update the Linear payoff issue when the debt was deliberate.

## Serverless function size (Vercel)

Vercel rejects Node serverless functions above **250 MiB uncompressed** per route. Measure after `next build` like production: `apps/web/scripts/serverless-function-size-guard.mjs` sums each route’s `.nft.json` trace. Grandfathered sizes live in `apps/web/scripts/serverless-function-size-baseline.json` (shrink-only); the hard cap applies to routes not yet baselined.

## Ratchet index (reuse — do not duplicate)

| Guard | Baseline / config |
|------|-------------------|
| Type-safety escapes | `scripts/invariants/type-safety-ratchet.baseline.json` |
| Test quality | `scripts/test-quality/ratchets.json` |
| Wall-clock tests | `scripts/lib/wall-clock-test-guard.ratchet.json` |
| Workflow token budget | `scripts/lib/workflow-token-budget.ratchet.json` |
| Web typecheck lane | `scripts/invariants/type-safety-ratchet.baseline.json`, CI lanes in `scripts/lib/ci-repo-lanes.mjs` |
| Route initial JS | `apps/web/scripts/route-js-budgets.json` |
| Serverless uncompressed | `apps/web/scripts/serverless-function-size-baseline.json` |

Record updated baselines in the PR body ratchet table when you tighten a floor.