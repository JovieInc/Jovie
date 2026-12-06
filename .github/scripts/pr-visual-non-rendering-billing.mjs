// Billing and Stripe server paths that render no markup. Split from
// pr-visual-non-rendering-files.mjs to keep it under the size-500 guard;
// the set there spreads this list unchanged.
export const BILLING_NON_RENDERING_FILES = [
  // Stripe webhook and billing reconciliation server code; no UI (JOV-14727).
  'apps/web/app/api/cron/billing-reconciliation/route.ts',
  // Daily billing receipts and payment follow-through affect the ledger.
  'apps/web/app/api/cron/daily-maintenance/route.ts',
  'apps/web/lib/billing/subscription-conversion.server.ts',
  'apps/web/lib/billing/trial-analytics.server.ts',
  'apps/web/lib/stripe/webhooks/post-activation.ts',
  'apps/web/app/api/cron/cleanup-idempotency-keys/route.ts',
  'apps/web/app/api/cron/process-workflow-runs/route.ts',
  'apps/web/app/api/dashboard/first-ready/route.ts',
  'apps/web/app/api/stripe/webhooks/route.ts',
  // Checkout creation and subscription cancellation return JSON; exact-origin
  // selection validates URLs. Their route and origin suites prove behavior,
  // with no rendered markup.
  'apps/web/app/api/stripe/cancel/route.ts',
  'apps/web/app/api/stripe/checkout/route.ts',
  'apps/web/lib/stripe/checkout-return-origin.ts',
];
