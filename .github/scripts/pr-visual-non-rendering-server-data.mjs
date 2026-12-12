// Server data layer for the PR visual capture router: the Drizzle client and
// table definitions, billing persistence and status caches, entitlement and
// flag reads, rate limiters and the env schema. They return values and markup
// is owned by the components that render them.
// Split from pr-visual-non-rendering-files.mjs to stay under the size-500 guard.
export const SERVER_DATA_FILES = [
  'apps/web/lib/billing/webhook-replay.ts',
  // Billing status JSON + Redis stale cache; TasksRoute/tasks-gate callers
  // capture the painted mount/upgrade surface on /app/tasks.
  'apps/web/app/api/billing/status/route.ts',
  'apps/web/lib/billing/status-cache.ts',
  'apps/web/lib/privacy/data-classes.ts',
  'apps/web/lib/db/client/connection.ts',
  'apps/web/lib/db/client/schema-db.ts',
  'apps/web/lib/db/client/types.ts',
  'apps/web/lib/db/fleet-task-scope.ts',
  'apps/web/lib/db/schema/action-executions.ts',
  'apps/web/lib/db/schema/api-keys.ts',
  'apps/web/lib/db/schema/creator-person-facts.ts',
  'apps/web/lib/db/schema/enums.ts',
  'apps/web/lib/db/schema/index.ts',
  'apps/web/lib/db/schema/profile-creation-attributions.ts',
  'apps/web/lib/db/schema/tasks.ts',
  'apps/web/lib/entitlements/server.ts',
  // Server-side flag decisions: they return values and render nothing.
  'apps/web/lib/flags/registry.ts',
  'apps/web/lib/flags/server.ts',
  'apps/web/lib/rate-limit/agent-profile-config.ts',
  'apps/web/lib/rate-limit/agent-profile-limiters.ts',
  'apps/web/lib/rate-limit/ai-egress.ts',
  'apps/web/lib/rate-limit/config.ts',
  'apps/web/lib/rate-limit/index.ts',
  'apps/web/lib/rate-limit/limiters.ts',
  'apps/web/lib/rate-limit/outage-policy.ts',
  'apps/web/lib/rate-limit/utils.ts', // HTTP response headers and quota helpers
  // Server env schema: validation only, renders nothing.
  'apps/web/lib/env-server-schema.ts',
  'apps/web/lib/screenshots/registry.ts',
  'apps/web/lib/stripe/customer-sync.ts',
  'apps/web/lib/stripe/customer-sync/billing-info.ts',
  'apps/web/lib/stripe/customer-sync/index.ts',
  'apps/web/lib/stripe/customer-sync/queries.ts',
  'apps/web/lib/stripe/customer-sync/types.ts',
  'apps/web/lib/stripe/customer-sync/update-status.ts',
  'apps/web/lib/stripe/webhooks/base-handler.ts',
  'apps/web/lib/stripe/webhooks/handlers/payment-handler.ts',
  'apps/web/lib/stripe/webhooks/handlers/subscription-handler.ts',
  'apps/web/lib/stripe/webhooks/reconciliation.ts',
  'apps/web/lib/stripe/webhooks/utils.ts',
];
