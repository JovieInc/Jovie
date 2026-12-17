# Entitlements

Who gets each feature, the free and paid limits, and how and where it is gated.
One source of truth, enforced the same way on every surface: web app, chat,
mobile chat, MCP, CLI, public API, iOS, public profiles and email.

Founder ask (Tim, Dec 17 2026, voice): "one decision tree that you run through
for any feature existing, like legacy or new … a consistent contract so that
anywhere that it is exposed … properly ties back into that … each surface
should have its own rules of how do you gate this … Summer and all that should
be able to figure out what the moves are for activation."

## The contract

| Layer | Owner | Rule |
| --- | --- | --- |
| Plan values | `apps/web/lib/entitlements/registry.ts` | Free / Pro / Max / Trial booleans and numeric limits. The only place a limit number or plan grant lives. |
| Resolution | `apps/web/lib/entitlements/server.ts`, `creator-plan.ts` | Who the user is right now: auth, admin, billing, trial, `isPro`. Degrades to Free with `billingVerification: 'unavailable'`, never throws. |
| Decision | `apps/web/lib/entitlements/verdict.ts` | `decideEntitlement(resolved, key, { used })` returns one typed verdict: allowed, or `ENTITLEMENT_REQUIRED` / `QUOTA_EXHAUSTED` / `ENTITLEMENT_UNVERIFIED` with the lowest plan that unlocks it (derived from the registry). |
| Presentation | `apps/web/lib/entitlements/surfaces.ts` | `presentDenial(verdict, surface)`: same verdict, per-surface shape. |
| Feature answers | `apps/web/lib/entitlements/features.ts` | `FEATURE_CATALOG`: the decision tree answered once per feature. A test fails if a registry key has no entry. |
| Signal | `logEntitlementDenial(toDenialSignal(verdict, ctx))` | One `entitlement_denial` event for every denial on every surface. |
| Ratchet | `scripts/entitlement-gate-guard.mjs` | Blocks new raw plan comparisons and registry bypasses in `apps/web`; grandfathered sites only shrink. |

Error codes are the canonical Actions vocabulary in
`packages/action-contracts/errors.ts`. No surface invents a code
(`PLAN_UNAVAILABLE`, `TASKS_WORKSPACE_LOCKED`, `DAILY_LIMIT_REACHED` and
`upgrade_required` are legacy and get paid down).

## Decision tree

Run it for every feature, new or legacy. The answers go in `FEATURE_CATALOG`;
the plan values go in the registry.

1. **Is it worth gating at all?** If gating it would block activation (the
   user's first "this works" moment), it is free. Merch generation is the
   exception Tim set: paid-only (Dec 17 2026).
2. **Feature or limit?** A feature is on or off per plan (boolean key). A
   limit is a count per period (numeric key; `null` = unlimited). Prefer a
   free limit over a hard lock when usage is what proves value.
3. **Who sees the gate?** Creator-facing gates may upsell. Fan-facing gates
   (public profile, release pages, emails) are always hidden: never show a
   creator's paywall to their fans.
4. **Free value.** What Free gets (off, or a limit). Free must still deliver
   the job the user signed up for.
5. **Paid values per plan.** Pro and Max values, in upgrade order. The lowest
   plan that grants it is derived, never typed into copy.
6. **Where is it exposed?** List every surface a user can reach it from
   (web, chat, mobile chat, MCP, CLI, API, iOS, public, email).
7. **Where is it enforced?** Server-side on every exposed surface, at the
   point of use (the route, action or tool that does the work), never only in
   the UI. Client checks are presentation, not enforcement.
8. **How is usage metered?** Name the counter for every limit (Redis window,
   DB count, ledger). No meter, no limit: a limit nobody counts is a claim.
9. **How does each surface present the denial?** Use the surface rules below;
   only add a per-feature override when the default would confuse.
10. **What happens when billing can't be read?** `ENTITLEMENT_UNVERIFIED`:
    retry, keep a just-paid user working via the billing status cache, never
    pitch an upgrade to someone who may already pay. Never fail open to
    unlimited and never fail below the Free value.

A feature is done when its catalog entry is `enforced`: every exposed
surface enforces it server-side through `decideEntitlement`, and every denial
emits the signal.

## Surface rules

Same verdict everywhere; only the presentation changes.

| Surface | Presentation |
| --- | --- |
| Web app | At the point of use. Feature: inline lock with one `UpgradeButton`. Limit: usage banner (`UsageLimitUpgradePrompt`) showing used / limit. Billing unverified: quiet retry state, no upsell. |
| Public API, MCP | HTTP 402 for `ENTITLEMENT_REQUIRED` and for `QUOTA_EXHAUSTED` when a higher plan raises the limit; 429 when no plan does; 503 + `retryable` for `ENTITLEMENT_UNVERIFIED`. Body `{ error: { code, messageKey, message, retryable, gate, upgrade?, quota? } }`. MCP keeps the code in `error.data`. Never 403 (that means auth) and never 200 with empty data. |
| CLI | One plain-text line from the verdict plus `jovie upgrade`; the JSON body under `--json`; a distinct exit code for entitlement denials. |
| Chat (web and mobile) | The tool stays visible to the model as a locked stub; the stub returns the locked payload; the UI shows one upgrade CTA per assistant message. Quota hits carry upgrade data, not a bare 429. |
| iOS | Structured error and a handoff to `settings.billing` (web). Swift never evaluates entitlements (`packages/action-contracts/bindings/swift.md`). |
| Public profile, email | Hidden. The feature silently does not render or send. |
| Image / visual | When a generated asset is the paid output (merch, album art), a free preview may render watermarked or low-res at the point of use, with the upgrade CTA beside it. Decided per feature in the catalog. |

## Moves for activation (Summer)

Summer reads, per entitlement key: denials by surface and plan
(`entitlement_denial`), upgrade CTA shown and clicked
(`upgrade_*`, `usage_limit_upgrade_*`), usage against limit from each meter,
and conversions after a denial. From that Summer proposes moves:

- **Raise a free limit** when a gate fires before activation and denials do
  not convert.
- **Move a feature down a plan** when it drives activation more than upgrades.
- **Move a feature up a plan, or add a limit,** when usage is heavy and it
  is what paying users cite.
- **Fix a gate** when the catalog shows it `ungated`, `ui-only` or `partial`.

Every move is a proposal with the data behind it. Changing live pricing, plan
contents, limits users are charged against, or taking a feature away from
current users is Tim's call (spending and pricing taste). Agents fix gate
correctness (wrong plan named, fail-open, missing server check on a feature
that is already paid everywhere it is sold) without asking.

## Ratchet

`entitlement-gate-guard` launched with 127 grandfathered sites in 51 files
(Dec 17 2026). New sites fail CI. One paydown job routes them through the
contract; `--write` lowers the ratchet as files clear. Inventory and drift:
[`docs/entitlements/inventory.md`](../docs/entitlements/inventory.md).
