// Webhook verification and signing-secret plumbing emits no markup.
// Split from pr-visual-non-rendering-files.mjs to stay under the size-500 guard.
export const WEBHOOK_SECRET_FILES = [
  'apps/web/app/api/webhooks/resend-inbound/route.ts',
  'apps/web/lib/env-server-schema-storage.ts',
  'apps/web/lib/env-server-schema-commerce.ts',
  'apps/web/lib/printful/client.ts',
  'apps/web/lib/printful/webhook-signature.ts',
  'apps/web/lib/security/webhook-secret-encoding.ts',
  // Stripe event ledger, its schema and stored-event replay: database rows only.
  // tests/integration/stripe-webhook-endpoint-ownership.test.ts proves them.
  'apps/web/lib/billing/sync-remediation.ts',
  'apps/web/lib/db/schema/billing.ts',
  'apps/web/lib/stripe/webhooks/event-ledger.ts',
];
