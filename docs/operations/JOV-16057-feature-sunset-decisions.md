# Feature sunset decisions

[Linear issue](https://linear.app/jovie/issue/JOV-16057/decide-which-unused-features-to-sunset)

Tim, choose one option per feature. Recommendations are provisional. A blank
choice keeps the current rollout in place. For each confirmed Sunset, file a
separate removal issue linked to JOV-16057 and record its ID alongside the
choice. Check for outstanding customer obligations and shared callers before
removing a feature.

## Evidence for November 6 through December 5, 2026 UTC

The worksheet uses the 30 complete days before December 6. Production usage
counts are unverified. Each entry identifies the completion signal to query
and the code-backed upkeep estimate. The estimate compares engineering and
operational obligations. Monthly spend and support hours are unverified.
[Flag defaults](../../apps/web/lib/flags/contracts.ts) describe source behavior.
Confirm production overrides and exclude staff, preview and test traffic when
collecting usage. Check for active users or obligations from before the
window as well.

The [product surface registry](../../canon/product-surfaces.json) lists ten
apps and helps identify shared callers. The choices below cover the eight
features named in the issue.

## Merch with Printful

**30-day usage:** Unverified. Count paid orders and distinct creators with a
paid order in the [merch order records](../../apps/web/lib/db/schema/merch.ts).

**Upkeep: High.** Catalog availability, Stripe payments, fulfillment jobs,
Printful webhooks and payout reconciliation span two providers.
[Order handling](../../apps/web/lib/merch/orders.ts)

**Suggested pick: Sunset** if demand and outstanding orders are both absent.
Keep order, refund and payout handling available until obligations clear.

- [ ] Keep
- [ ] Sunset

## Apple Wallet profile pass

**30-day usage:** Unverified. Count passes issued and device registrations.
Check existing registrations separately before retirement.
[Wallet records](../../apps/web/lib/db/schema/wallet.ts)

**Upkeep: Medium.** Pass signing certificates, device registrations and
delivery of pass updates require ongoing support.
[Pass operations](../APPLE_WALLET_PROFILE_PASS.md)

**Suggested pick: Sunset** if issuance and active installations show no
customer demand. Account for installed passes in the removal issue.

- [ ] Keep
- [ ] Sunset

## Teleprompter

**30-day usage:** Unverified. Count web recording saves and kept studio takes.
The [web events](../../apps/web/lib/teleprompter/analytics.ts) use the
[client analytics transport](../../apps/web/lib/analytics.ts). Measure iOS
recording separately.

**Upkeep: High.** Camera and microphone permissions, capture orientation,
local recording and media uploads require web and native QA.
[iOS capture controller](../../apps/ios/Jovie/Features/Teleprompter/TeleprompterCaptureController.swift)

**Suggested pick: Keep** until both capture paths are measured. Sunset if
neither produces meaningful creator use. Preserve access to saved recordings.

- [ ] Keep
- [ ] Sunset

## AI connectors beta

**30-day usage:** Unverified. Count creators who complete beta OAuth and who
use a connected account. Check existing connected accounts and scope the
counts to the beta flow.
[Connector accounts and sync state](../../apps/web/lib/db/schema/connectors.ts)

**Upkeep: High.** OAuth scopes, token refresh, provider sync, and revocation
and data cleanup create ongoing operational work.

**Suggested pick: Sunset** the beta entry points if there are no active beta
users. Inventory shared provider connections before removing anything.

- [ ] Keep
- [ ] Sunset

## Album-art generation

**30-day usage:** Unverified. Count completed generations and releases with
generated art applied. Count provider jobs separately to estimate unit spend.
[Artwork flow](../album-art-generation.md)

**Upkeep: Medium.** Image generation incurs per-call provider costs and
requires rendering, storage and provider maintenance.

**Suggested pick: Sunset** generation if creators rarely apply its output.
Keep serving artwork already applied to releases.

- [ ] Keep
- [ ] Sunset

## Creator finance

**30-day usage:** Unverified. Confirm release-gate overrides, then count
creators with a successful finance sync or export. Check linked accounts
and retention obligations before retirement.
[Finance records](../../apps/web/lib/db/schema/finance.ts)

**Upkeep: High.** Financial data handling, account sync, transaction
classification, exports and release controls create a support burden even
when access is limited. [Release gate](../../apps/web/lib/finance/flags.ts)

**Suggested pick: Sunset** if the rollout has no committed cohort and the
account and retention review clears.

- [ ] Keep
- [ ] Sunset

## Visibility audit offer

**30-day usage:** Unverified. Count paid audit orders and open fulfillment or
refund obligations for this offer in Stripe.
[Offer endpoint](../../apps/web/app/api/visibility-audit/offer/route.ts)

**Upkeep: Medium.** Checkout requires ongoing payment and fulfillment support
when orders exist. The offer also carries its own gate and checkout path.

**Suggested pick: Sunset** if no paid or outstanding orders and no scheduled
offer remain.

- [ ] Keep
- [ ] Sunset

## Release plan demo

**30-day usage:** Unverified. Count production demo plan interactions and
confirm any active demo commitments. Exclude development and preview, where
the demo has a separate enablement path.
[Flag resolution](../../apps/web/lib/flags/server.ts)

**Upkeep: Low.** The mock plan, fixtures and event handlers add maintenance
and test coverage as release planning evolves.
[Demo fixtures](../../apps/web/lib/release-planning/demo-plan.ts)

**Suggested pick: Sunset** the demo if it has no active rollout or demo
commitment. Preserve shared release-planning behavior.

- [ ] Keep
- [ ] Sunset
