# Jovie money path and production correctness

Owner: @itstimwhite ([CODEOWNERS](../../.github/CODEOWNERS)). Scope: [JOV-17067](https://linear.app/jovie/issue/JOV-17067/cto-plan-jovie-money-path-correctness-checks-dependency-spofs), the Jovie slice of I-13.

## 1. Money path

The I-9 exit criterion is one real artist who enters on the production homepage, signs up, starts a trial, converts to paid and receives the paid entitlement. The funnel must show the journey. The source links below identify the implementation and its CODEOWNERS fallback; the final column defines the evidence to collect for the same artist, with a red result for a broken handoff.

| Step | Code owner and source | Required evidence |
| --- | --- | --- |
| Landing → claim/start | @itstimwhite · [home](<../../apps/web/app/(home)/page.tsx>), [claim form](../../apps/web/components/features/home/claim-handle/ClaimHandleForm.tsx) | A logged-out artist finds their identity and the primary CTA enters the correct claim/start flow. |
| Claim/start → auth | @itstimwhite · [claim start](../../apps/web/app/claim/start/route.ts), [start page](<../../apps/web/app/(dynamic)/start/page.tsx>) | Claim/start resolves the correct artist and carries the selected identity and plan through the auth redirect. Verify signup and existing-account sign-in independently. [JOV-17054](https://linear.app/jovie/issue/JOV-17054) |
| Signup/auth → onboarding | @itstimwhite · [signup](<../../apps/web/app/(auth)/signup/page.tsx>), [Better Auth handler](<../../apps/web/app/api/auth/[...all]/route.ts>) | Real auth establishes a session and returns the artist to the authorized next step with claim intent intact. Expect a signup receipt correlated with the visit. |
| Onboarding → dashboard | @itstimwhite · [onboarding](../../apps/web/app/onboarding/page.tsx), [claim API](../../apps/web/app/api/onboarding/claim/route.ts), [dashboard](<../../apps/web/app/app/(shell)/dashboard/page.tsx>) | Onboarding persists the artist's profile, and the dashboard loads for the same account. Free users can load the shell and use its navigation without a server-action 500. [JOV-17050](https://linear.app/jovie/issue/JOV-17050) |
| Dashboard or onboarding offer → Checkout | @itstimwhite · [onboarding checkout](../../apps/web/app/onboarding/checkout/page.tsx), [Stripe Checkout API](../../apps/web/app/api/stripe/checkout/route.ts) | The selected plan and interval resolve to the intended Stripe price, Checkout opens for the same artist and the return URL carries the Checkout session. [JOV-17055](https://linear.app/jovie/issue/JOV-17055) |
| Trial → paid → entitlement | @itstimwhite · [Stripe webhook](../../apps/web/app/api/stripe/webhooks/route.ts), [subscription handler](../../apps/web/lib/stripe/webhooks/handlers/subscription-handler.ts), [session verification](../../apps/web/app/api/billing/checkout-session/route.ts), [success state](../../apps/web/app/billing/success/checkout-success-state.ts) | Verify Checkout ownership and completion, the trial entitlement, then the paid subscription and paid feature access following conversion. Missing, mismatched or pending evidence must render recovery or confirmation rather than a paid success state. Webhook replay must preserve the outcome. [JOV-6442](https://linear.app/jovie/issue/JOV-6442) |

Use [signup funnel capture](../../apps/web/lib/analytics/signup-funnel.server.ts) and the [founder funnel](../../apps/web/lib/admin/founder-funnel.ts) as source evidence for measurement. The founder funnel aggregates database counts. Reconcile those counts with correlated visit, signup, trial and paid evidence for the same production artist before declaring I-9 complete. A completed Checkout session or trial is insufficient evidence of paid conversion.

Every Jovie issue or flow outside these handoffs, their correctness evidence or a required dependency is **secondary** for this plan. Public profile views and smart-link click accounting are secondary to paid signup and remain tracked in [JOV-17052](https://linear.app/jovie/issue/JOV-17052). Performance and polish work is secondary until all three steps are complete.

## 2. Checks that can fail

Map each handoff to the [31-case cone catalog](../../scripts/lib/prod-cone-cases.mjs): entry (4), claim/auth (6), free state (4), offer (5), checkout/payment (8) and post-pay activation (4). Use the [signup smoke spec](../../apps/web/tests/e2e/signup-funnel.smoke.spec.ts) for signup coverage and the release cone for the full sequence. A fixture run proves behavior under its fixture conditions. Production certification requires the serving revision, case-level outcomes for all 31 cone cases, and the production journey evidence above. Missing evidence, skipped required cases and an unverified serving revision leave certification incomplete.

| Signal reported in the issue | Required verdict | Tracking |
| --- | --- | --- |
| [Golden Path Nightly](../../.github/workflows/golden-path-nightly.yml) dispatches a downstream run. | The source already distinguishes dispatch from promotion evidence. Take the actual scenario verdict from the [downstream report](../../.github/workflows/golden-path.yml) for the dispatched revision. Failed dispatch, missing report or failed scenario provides no green verdict. | [JOV-17049](https://linear.app/jovie/issue/JOV-17049) |
| [Synthetic specs](../../.github/workflows/synthetic-monitoring.yml) tolerate step errors. The issue recorded 7 red runs out of 10. | The workflow already fails on a non-passing parsed status. Verify that a failed assertion, skipped required case or absent result reaches that verdict. Keep artifact upload and notification independent of the verdict. | [JOV-17049](https://linear.app/jovie/issue/JOV-17049) |
| Certification job [147217209790](https://linear.app/jovie/issue/JOV-17067) stopped at the Pen fingerprint step, per the issue. | Move the [Pen checks](../../scripts/lib/prod-cert.mjs) out of functional certification. Produce a case-level verdict even when an unrelated artifact is unavailable. Add coverage for each mapped handoff. | [JOV-17049](https://linear.app/jovie/issue/JOV-17049), [JOV-9854](https://linear.app/jovie/issue/JOV-9854) |
| The issue counted 19 E2E files with Clerk credential gates after the Better Auth migration. | Required auth scenarios execute against supported Better Auth fixtures. Report executed cases and fail when required coverage skips. Retire obsolete cases with equivalent coverage accounted for. | [JOV-17062](https://linear.app/jovie/issue/JOV-17062) |
| The issue cited a stale [coverage heatmap](../TEST_COVERAGE_HEATMAP.md), zero global floors and informational 60% patch coverage. | Regenerate evidence for the reviewed revision. Show the scenario and assertion covering each handoff and its failure mode. An aggregate coverage figure alone cannot certify the path. | [JOV-17046](https://linear.app/jovie/issue/JOV-17046) |
| The issue cited mutation floors across 13 files and 825 file-level survivor tickets. | Tie billing and auth survivors to a money-path assertion. Demonstrate that an incorrect redirect, entitlement decision or price mapping makes the corresponding check fail. | [JOV-17046](https://linear.app/jovie/issue/JOV-17046) |
| Default tests reach paid services, and the issue reports production database credentials in merge-queue jobs. | Default suites use mocks or isolated fixtures, and unallowlisted live calls fail. Merge-group jobs use isolated credentials. Record live verification only through the explicit live lane. | [JOV-17057](https://linear.app/jovie/issue/JOV-17057), [JOV-17062](https://linear.app/jovie/issue/JOV-17062) |

JOV-17067 recorded 11/31 cone cases for its incident snapshot. Current production status requires a fresh run against the serving revision. Track release certification in [JOV-9854](https://linear.app/jovie/issue/JOV-9854).

## 3. Dependency graph and failure priority

Arrows point from a caller or result to its dependency. The repository establishes shared client and session dependencies. Production topology and failover need runtime evidence.

```mermaid
flowchart LR
    Landing --> Claim
    Claim --> ArtistLookup["Spotify fallback when reach is missing"]
    Claim --> Auth["Better Auth and claim intent"]
    Claim --> DB["Neon / Postgres client"]
    Auth --> DB
    Onboarding --> Auth
    Onboarding --> DB
    Dashboard --> Auth
    Dashboard --> DB
    Dashboard --> Tasks["Tasks badge entitlement gate"]
    Checkout --> Auth
    Checkout --> Stripe["Stripe Checkout and price mapping"]
    Webhook["Stripe webhook"] --> Stripe
    Webhook --> DB
    Entitlement["Verified return and paid access"] --> Auth
    Entitlement --> Stripe
    Entitlement --> DB
    Certification --> ServingRevision["Serving Vercel revision"]
    Certification --> Clock["Scheduled harness dispatch and result"]
```

| Rank | Dependency | Blast radius and verification |
| --- | --- | --- |
| 1 | Shared [Neon/Postgres client](../../apps/web/lib/db/client/connection.ts) | Source confirms shared database access across claim, authenticated session context, dashboard and Stripe billing state. Confirm production endpoint and recovery topology with the DevOps slice of I-13. Exercise a transient DB failure and verify recovery preserves claim and entitlement state. |
| 2 | [Better Auth](<../../apps/web/app/api/auth/[...all]/route.ts>) and [session context](../../apps/web/lib/auth/session.ts) | Session establishment or claim continuation failure stops activation and authenticated checkout. Exercise both auth entry points with preserved artist and plan [JOV-17054](https://linear.app/jovie/issue/JOV-17054). |
| 3 | Stripe, webhook ingestion and price mapping | A completed payment can fail to yield access if the price is unknown or entitlement persistence is delayed. Verify event replay, deferred confirmation and paid feature access [JOV-17055](https://linear.app/jovie/issue/JOV-17055), [JOV-6442](https://linear.app/jovie/issue/JOV-6442). |
| 4 | Dashboard [task stats action](<../../apps/web/app/app/(shell)/dashboard/tasks/task-actions.ts>) → Tasks entitlement gate | A secondary nav dependency can throw for free users before checkout. Verify a free account can navigate to checkout while paid Tasks access remains gated [JOV-17050](https://linear.app/jovie/issue/JOV-17050). |
| 5 | [Claim start](../../apps/web/app/claim/start/route.ts) → Spotify reach lookup | A missing stored reach count makes Spotify authoritative for that claim branch. Confirm the outage fails safely and the stored-reach branch proceeds [JOV-17046](https://linear.app/jovie/issue/JOV-17046). |
| 6 | [Production promotion](../../.github/workflows/production-controller.yml) and [scheduled verification](../../.github/workflows/golden-path-nightly.yml) | Performance/fleet gates can hold a candidate revision and scheduler or reporting failure can hide a regression. Bind certification to the serving revision and require a fresh result from the downstream job. Validate the Gem clock dependency with the DevOps slice of I-13 [JOV-9854](https://linear.app/jovie/issue/JOV-9854), [JOV-17049](https://linear.app/jovie/issue/JOV-17049). |

**Ship now** the path, failure criteria and dependency order. **Re-evaluate when** the next production run identifies the first failed handoff. **Then** address that dependency before work on secondary flows. The ordering follows breadth of artist impact, dependency on revenue delivery and release visibility.
