# Entitlements inventory (Dec 17 2026)

Snapshot taken when the contract in [canon/ENTITLEMENTS.md](../../canon/ENTITLEMENTS.md)
launched. Per-feature status lives in `apps/web/lib/entitlements/features.ts`
(`FEATURE_CATALOG`); this page is the narrative and the paydown list.

## What exists

- One registry (`lib/entitlements/registry.ts`): plans `free | trial | pro | max`
  (legacy `founding` → pro, `growth` → max), 29 boolean keys, 8 numeric limits.
- One resolver (`server.ts`) plus a second for public surfaces (`creator-plan.ts`).
- Chat has the only full paywall: locked tool stubs, one upgrade CTA per
  message, `entitlement_denial` demand signal.
- The Actions platform (`packages/action-contracts`) already defines the right
  vocabulary (`ENTITLEMENT_REQUIRED`, `QUOTA_EXHAUSTED`, `ENTITLEMENT_UNVERIFIED`,
  `upgrade`), but only discovery uses it; invoke is not wired for creator actions.

## Drift

**Denial shapes: 8, no shared one.** `{error}` 403 (most routes),
`{success:false,error}` (metadata, autopilot), 200 + empty list (insights),
404 / `notFound()` (promo downloads, public pages), 429 `RATE_LIMITED`
(chat quota), chat locked stub, `PLAN_UNAVAILABLE` / `TASKS_WORKSPACE_LOCKED`
/ `RELEASE_PLAN_LOCKED` / `DAILY_LIMIT_REACHED` / `upgrade_required` /
`ContactLimitError`. No route returns 402.

**Surfaces.** Mobile chat skips locked stubs and the verified-Pro tool
downgrade. MCP routes have no entitlement checks. The CLI maps 403 to "check
your credentials" and has no plan branch; it drops the `plansUrl` on the
smart-link limit. iOS has no plan handling (opens web billing). Weekly chat
quota denials carry no upgrade data.

**Bypasses (127 sites, 51 files, grandfathered by the ratchet).** Raw `isPro`
in insights, promo downloads and SMS access; `hasAdvancedFeatures` for
double-opt-in-off; `user.plan === 'growth'` misses `max`; `usePlanGate`
indexes the registry directly and ignores server overrides; tool-error
classification sniffs message text.

**Limits outside the registry.** `FREE_LINKS_PER_MONTH = 3`,
`SMART_LINK_SOFT_CAP = 100` (copied in 3 files), `apps/web/lib/notifications/quota.ts`
`QUOTA_LIMITS` (free/pro/enterprise), plan-tiered Apple Music limiters, chat
tool step limits (8 / 3), file cap 20 per message.

## Correctness bugs (agents fix, no pricing change)

All six fixed in the first paydown slice (JOV-17481), each with a regression
test: public plans honour `isPro` and legacy names, the release email check
canonicalises `founding`/`growth`, release plan denials name Max, canvas
generation gates on `canGenerateAlbumArt`, the email quota tier follows the
creator's plan, and billing outages fall back to Free's limits
(`UNVERIFIED_ENTITLEMENTS`) instead of failing open or dropping below Free.

1. `creator-plan.ts` ignores `isPro`: a cancelled user stored as `pro` keeps
   Pro on public surfaces (pixels, pre-release pages, promo downloads, emails).
2. `release-email-cap.ts` uses `Object.hasOwn(ENTITLEMENT_REGISTRY, plan)`, so
   `founding` and `growth` subscribers lose included release emails.
3. Release plan denial says Pro and logs `planRequired=pro`; only Max grants it.
4. `canvas/generate` checks `aiCanUseTools` (true on Free) while its copy says
   Pro is required.
5. `apps/web/lib/notifications/quota.ts` defaults every creator to the Free quota tier
   (no caller passes a tier; inferred, stored rows not checked).
6. Fail-open: contacts limit skipped when entitlements throw; retouch treats
   missing entitlements as unlimited. Analytics falls back to 7 days, below
   Free's 30.

## Pricing calls (decided Dec 17 2026)

Sold as paid, but free users could use them. Tim delegated the seven calls to
an agent on Dec 17 2026; the rules applied were revenue is king, premium not
consumer, and the ship bar. With no paid customers yet, the blast radius of
either choice is small.

| Feature | Sold on | Call | Why |
| --- | --- | --- | --- |
| Pre-save campaigns | Pro | Keep Pro, enforce | Release-time upgrade moment that rivals charge for |
| Tips & payments | Pro | Move to Free | Jovie earns a platform fee on every tip, so a paywall blocks revenue |
| Stripe Connect payouts | Max | Move to Free | Tips cannot pay out without it; Max-only left Pro tips unusable |
| Traffic quality filtering (self-exclusion) | Pro | Move to Free | Stats that count the artist's own visits break trust in every number |
| Advanced analytics | Pro | Keep Pro, enforce | 180-day history already enforced; gate the geographic breakdown |
| AI pitch generation (1 / 5 / unlimited) | all | Keep limits, count them | Each pitch costs inference |
| Chat file uploads (5 per batch on Free) | all | Keep, enforce server-side | Cost and abuse cap |

The "enforce" rows are part of the paydown job (JOV-17481). The Free moves
shipped with the registry change that recorded these calls.

Advertised with nothing behind them: URL encryption (Pro); fan subscriptions,
email campaigns, API keys, team management, webhooks, white label, A/B testing
(Max). Dead keys stay in the registry as `no-feature` until shipped or removed
from pricing.

## Instrumentation gaps

`entitlement_denial` fires only from chat stubs and the Tasks gate; none of the
HTTP 403s, the chat 429, the retouch limit or the contacts limit emit it. No
"shown" event for the Tasks interstitials, `ChatUsageAlert`,
`SmartLinkGateBanner`, the chat upload lock or `PresenceLockAffordance`.
Pitch generation and file uploads have no meter.
