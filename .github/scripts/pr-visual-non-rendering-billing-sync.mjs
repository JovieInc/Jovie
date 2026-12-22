// Billing status, Stripe sync and entitlements.
export const BILLING_SYNC_FILES = [
  'apps/web/lib/billing/webhook-replay.ts',
  'apps/web/lib/entitlements/server.ts',
  'apps/web/lib/stripe/customer-sync.ts',
  'apps/web/lib/stripe/customer-sync/billing-info.ts',
  'apps/web/lib/stripe/customer-sync/index.ts',
  'apps/web/lib/stripe/customer-sync/queries.ts',
  'apps/web/lib/stripe/customer-sync/update-status.ts',
  'apps/web/lib/stripe/webhooks/base-handler.ts',
  'apps/web/lib/stripe/webhooks/handlers/payment-handler.ts',
  'apps/web/lib/stripe/webhooks/handlers/subscription-handler.ts',
  'apps/web/lib/stripe/webhooks/reconciliation.ts',
  'apps/web/lib/stripe/webhooks/utils.ts',
  // Billing status JSON + Redis stale cache; TasksRoute/tasks-gate callers
  // capture the painted mount/upgrade surface on /app/tasks.
  'apps/web/app/api/billing/status/route.ts',
  'apps/web/lib/billing/status-cache.ts',
];
