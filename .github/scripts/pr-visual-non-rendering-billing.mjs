// Connector OAuth, connections data and billing/checkout server code: they
// return redirects, JSON or ledger writes and render no markup. Split from
// pr-visual-non-rendering-files.mjs to stay under the size-500 guard.
export const CONNECTOR_BILLING_FILES = [
  // Backend paths for production analytics and public acquisition APIs.
  'apps/web/app/api/acquisition/route.ts',
  // JOV-230: public beacons and the durable claim behind them return JSON and
  // a counted/filtered/duplicate verdict; neither paints. Their route suites
  // prove the dedupe, fail-open and empty-UA behavior.
  'apps/web/app/api/px/route.ts',
  'apps/web/lib/traffic/write-dedupe.ts',
  'apps/web/lib/rate-limit/public-anonymous-config.ts',
  'apps/web/lib/rate-limit/public-anonymous-limiters.ts',
  'apps/web/lib/tracking/fire-subscribe-event.ts',
  'apps/web/lib/tracking/forwarding/index.ts',
  // JOV-13165: the MCP OAuth issuer signs and verifies credentials without rendering markup.
  'apps/web/lib/ovie/mcp/oauth.ts',
  // Server startup checks validate deployment configuration before any render.
  'apps/web/lib/env-validation-rules.ts',
  // OAuth start handlers: 302 to the provider or back with ?error=; no markup.
  // scripts/connector-outcome-probe.ts proves them against production.
  'apps/web/app/api/connectors/google/authorize/route.ts',
  'apps/web/app/api/connectors/spotify/authorize/route.ts',
  'apps/web/app/api/connectors/youtube/authorize/route.ts',
  // Settings Connections loaders/availability/token vault/types: server-only
  // data. ConnectorsClient + ConnectorCard capture the painted surface.
  'apps/web/app/app/(shell)/settings/connectors/connectors-data.ts',
  'apps/web/lib/connectors/availability.server.ts',
  'apps/web/lib/connectors/token-vault.ts',
  'apps/web/lib/utils/pii-encryption.ts',
  'apps/web/lib/connectors/types.ts',
  // Stripe webhook and billing reconciliation server code; no UI (JOV-14727).
  'apps/web/app/api/cron/billing-reconciliation/route.ts',
  // JOV-17550: live-subscription lookup, sweep and reconciliation helpers write
  // billing state and return data; their unit suites cover them.
  'apps/web/lib/billing/reconciliation/live-subscription-sweep.ts',
  'apps/web/lib/billing/reconciliation/orphaned-subscription-handler.ts',
  'apps/web/lib/billing/reconciliation/stale-customers.ts',
  'apps/web/lib/billing/reconciliation/status-mismatch-fixer.ts',
  'apps/web/lib/stripe/live-subscription.ts',
  'apps/web/lib/stripe/webhooks/handlers/charge-handler.ts',
  // Subscription cancel, duplicate-checkout guard and plan-change schedule:
  // Stripe and DB calls, no markup. Their unit suites cover them.
  'apps/web/lib/stripe/duplicate-subscription.ts',
  'apps/web/lib/stripe/plan-change-schedule.ts',
  'apps/web/lib/stripe/plan-change.ts',
  'apps/web/lib/stripe/subscription-cancel.ts',
  'apps/web/lib/stripe/webhooks/handlers/checkout-handler.ts',
  // Merch order payment state and refunds: DB writes, no markup. The
  // merch-order formal model and unit suites cover them.
  'apps/web/lib/merch/order-refunds.ts',
  'apps/web/lib/merch/order-state.ts',
  'apps/web/lib/merch/orders.ts',
  // Tip webhooks and referral commissions: payment state and DB writes, no
  // markup. The refund-ordering formal model and unit suites cover them.
  'apps/web/app/api/webhooks/stripe-tips/route.ts',
  'apps/web/lib/db/schema/referrals.ts',
  'apps/web/lib/referrals/code-format.ts',
  'apps/web/lib/referrals/commission-reversals.ts',
  'apps/web/lib/referrals/service.ts',
  // Deleted-account unlink and the deleted-account plan guard: DB writes, no
  // markup. The billing-lifecycle model and unit suites cover them.
  'apps/web/lib/billing/deleted-account-billing.server.ts',
  'apps/web/lib/db/billing-status.ts',
  'apps/web/lib/stripe/customer-sync/billing-update-guards.ts',
  // Daily billing receipts and payment follow-through affect the ledger.
  'apps/web/app/api/cron/daily-maintenance/route.ts',
  'apps/web/lib/billing/subscription-conversion.server.ts',
  'apps/web/lib/billing/trial-analytics.server.ts',
  'apps/web/lib/stripe/webhooks/post-activation.ts',
  'apps/web/app/api/cron/cleanup-idempotency-keys/route.ts',
  'apps/web/app/api/cron/process-workflow-runs/route.ts',
  'apps/web/app/api/dashboard/first-ready/route.ts',
  'apps/web/app/api/stripe/webhooks/route.ts',
  'apps/web/app/api/webhooks/stripe-connect/route.ts',
  'apps/web/app/api/webhooks/stripe-merch/route.ts',
  'apps/web/app/api/webhooks/stripe-tips/route.ts',
  'apps/web/lib/stripe/webhooks/ingress.ts',
  'apps/web/lib/stripe/webhooks/signature-failure.ts',
  // Checkout creation and subscription cancellation return JSON; exact-origin
  // selection validates URLs. Their route and origin suites prove behavior,
  // with no rendered markup.
  'apps/web/app/api/stripe/cancel/route.ts',
  'apps/web/app/api/stripe/checkout/route.ts',
  'apps/web/lib/stripe/checkout-return-origin.ts',
  // JOV-9887: which paid promises are switched off, and the offer sentences.
  // Both return data; /pricing and /onboarding/checkout keep their captures.
  'apps/web/lib/billing/offer/claims.ts',
  'apps/web/lib/entitlements/delivery.ts',
  // Entitlement verdict, per-surface denial payloads and the feature catalog
  // return data only; verdict.test.ts proves them. Painted paywalls keep their
  // own capture inputs (canon/ENTITLEMENTS.md).
  'apps/web/lib/entitlements/features.ts',
  'apps/web/lib/entitlements/surfaces.ts',
  'apps/web/lib/entitlements/verdict.ts',
  // JOV-17481: server-side gates that return plans, budgets, retention and
  // demand events, not markup; their unit suites prove each verdict.
  'apps/web/lib/analytics/authorized-read.ts',
  'apps/web/lib/chat/tools/retouch-image.ts',
  'apps/web/lib/entitlements/creator-plan.ts',
  'apps/web/lib/entitlements/demand-signal.ts',
  // Billing-status cache generation counter: a Redis key bump, no markup.
  'apps/web/lib/entitlements/billing-status-cache-generation.ts',
  'apps/web/lib/services/retouching/executor.ts',
];
