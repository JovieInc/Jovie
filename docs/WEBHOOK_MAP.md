# Webhook Integration Map

> **Question this answers:** "Which webhooks handle this provider's events? What verification pattern do they use?"
>
> See [AGENTS.md — Guardrail #7: Public/Webhook Coordination Must Be Durable](../AGENTS.md#hard-guardrails-enforced-by-hooks) for webhook durability rules.

## Active Webhook Handlers

| Route | Provider | Verification | Events Handled | Key Side Effects |
|-------|----------|-------------|----------------|------------------|
| `/api/stripe/webhooks` | Stripe (subscriptions) | Stripe signature (`stripe-signature` + `STRIPE_WEBHOOK_SECRET`; off production only, test-mode events may also verify with `STRIPE_CANARY_WEBHOOK_SECRET` for the checkout canary) | `checkout.session.completed`, `checkout.session.expired`, `customer.subscription.created/updated/deleted`, `invoice.payment_succeeded/failed`, `charge.refunded`, `charge.dispute.created` | Idempotent via `stripeWebhookEvents` table. **checkout:** activates Pro, activates referrals. **subscription:** updates billing status, Slack notify. **payment failed:** revokes Pro, sends dunning email. **refund/dispute:** revokes Pro on a subscription charge and cancels the live Stripe subscription so reconciliation cannot restore it. |
| `/api/webhooks/blob/teleprompter-takes` | Vercel Blob | Ed25519 (`x-vercel-signature` + `BLOB_WEBHOOK_PUBLIC_KEY`, via `handleUploadPresigned`) | `blob.upload-completed` for teleprompter takes | Reads the stored size of the file the signed upload intent names and deletes it when it is over the per-take limit. Naturally idempotent: a repeat finds the file valid or gone. Storage errors return 5xx so Blob retries. |
| `/api/webhooks/instantly` | Instantly | Custom `Authorization: Bearer` header (`INSTANTLY_WEBHOOK_SECRET`, timing-safe; campaign-scoped) | `reply_received` | Records one `email_replied` funnel milestone per enrolled lead, deduped by the existing database unique key. Ignores auto-replies and unknown campaigns/contacts; fails closed on config, auth and persistence errors. See [commissioning runbook](runbooks/instantly-outbound-commissioning.md). |
| `/api/webhooks/linear` | Linear | HMAC-SHA256 (`linear-signature` + `LINEAR_WEBHOOK_SECRET`, timing-safe) | CodeRabbit plan-ready comment; JOV Triage issue change; JOV validation-receipt comment; JOV issue gaining, or closing with, a post-mortem/defect label | Durable Redis lock keyed by provider webhook identity (six-hour TTL, deterministic fallback). Definite dispatch rejection releases the lock; an ambiguous timeout stays locked so Linear cannot replay. Fires GitHub `repository_dispatch` (`linear_plan_ready`, `linear_triage_assess`, `linear_validation_receipt` for Linear Sync on Merge, `quality-gap-scan` for Quality Gap Finder); issue pickup is owned by upstream OpenAI Symphony polling Linear. |
| `/api/webhooks/printful` | Printful | HMAC-SHA256 (`x-pf-webhook-signature` + `PRINTFUL_WEBHOOK_SECRET`, timing-safe) | Order shipment, delivery, cancellation, failure, hold events | Idempotent via `webhookEvents`. Updates merch order fulfillment status and keeps failed/hold states from becoming payout-ready. |
| `/api/webhooks/resend` | Resend (delivery) | HMAC-SHA256 over `svix-timestamp.body` with `RESEND_WEBHOOK_SECRET` (timing-safe) | `email.bounced`, `email.complained`, `email.delivered`, `email.opened`, `email.clicked`, `email.sent`, `email.delivery_delayed` | Idempotent via `webhookEvents` table. **bounced/complained:** adds to suppression list, updates sender reputation, stops campaign enrollments. **delivered/opened/clicked:** logs engagement. |
| `/api/webhooks/resend-inbound` | Resend (inbound email) | Svix-style HMAC (`RESEND_INBOUND_WEBHOOK_SECRET`, 5-min timestamp window) | `email.received` | Parses recipient, looks up creator, creates/updates `emailThreads`, inserts `inboundEmails`, runs AI classification (category, priority, summary). |
| `/api/webhooks/sentry` | Sentry | HMAC-SHA256 (`sentry-hook-signature` + `SENTRY_WEBHOOK_SECRET`, timing-safe) | Issue alerts | Deduplication via Redis (60s TTL). Fires GitHub `repository_dispatch` (`sentry-issue`) with stack frames; Lane Fix Relay normalizes it into a remediation event. |
| `/api/webhooks/stripe-connect` | Stripe Connect | Stripe signature (`STRIPE_CONNECT_WEBHOOK_SECRET`) | `account.updated` | Updates `creatorProfiles.stripeOnboardingComplete` and `stripePayoutsEnabled`. |
| `/api/webhooks/stripe-merch` | Stripe (merch) | Stripe signature (`stripe-signature` + `STRIPE_WEBHOOK_SECRET_MERCH`) | `checkout.session.completed`, `charge.refunded` | **checkout:** marks merch orders paid, stores shipping details, enqueues Printful fulfillment, accrues manual payout ledger, attempts one-time first-sale artist SMS (dry-run unless `FIRST_SALE_TEXT_LIVE`). **full refund:** reverses ledger liability. **partial refund:** holds fulfillment/payout for manual review. |
| `/api/webhooks/stripe-tips` | Stripe (tips) | Stripe signature (`STRIPE_WEBHOOK_SECRET_TIPS`) | `checkout.session.completed`, `charge.refunded` | **checkout:** inserts into `tips` (idempotent on `paymentIntentId`). **refunded:** updates tip status. |

Auth lifecycle hooks run in [the Better Auth server](../apps/web/lib/auth/better-auth.ts), not an external webhook.

## Shared Patterns

**Idempotency:**

- Billing, merch and tips record Stripe events in `stripeWebhookEvents`, one row per endpoint. Stripe sends one event to every endpoint subscribed to its type, so a row closed by one endpoint never stops another. Billing's key is the Stripe event ID; the others are `merch:<event ID>` and `tips:<event ID>` ([event-ledger.ts](../apps/web/lib/stripe/webhooks/event-ledger.ts)). `processed_by` records who closed the row
- A subscription checkout belongs to billing. A checkout or refund with `metadata.merch_order_id` belongs to merch: if it reaches billing, billing queues it on merch's row for the merch endpoint or the billing-reconciliation replay. For any other event, each endpoint looks up whether it is its own
- A verified paid Stripe event that cannot be applied yet (unmapped price, unknown merch order, unattributable tip) is acknowledged only after its `stripeWebhookEvents` row is marked `reconciliation_status = 'needs_reconciliation'`; if that write fails the route returns 5xx so Stripe retries. Subscription and merch rows stay unprocessed, so the billing-reconciliation replay applies them exactly once after the fix. `/api/billing/health` reports the queue as `noEventsNeedReconciliation`.
- Instantly reply milestones use `leadFunnelEvents` and its unique `(lead_id, event_type)` key; `recordLeadFunnelEventReceipt` acknowledges only after persistence.
- Resend delivery and Printful webhooks use the `webhookEvents` table for the same purpose
- Linear webhooks use Redis-backed `acquireRecentDispatch` with a six-hour provider-identity lock; Sentry uses the same helper with a 60s TTL

**Verification methods:**

- **Instantly custom header:** Compares the dedicated bearer secret in constant time before parsing JSON. Instantly does not supply webhook HMAC signatures.
- **Stripe signature:** Used by all Stripe handlers. Verifies `stripe-signature` header via `stripe.webhooks.constructEvent()`
- **Manual HMAC-SHA256:** Used by Resend, Linear, Sentry. Computes HMAC over payload with timing-safe comparison
- **Vercel Blob Ed25519:** Verifies `x-vercel-signature` with the store's public key through the Blob SDK. The callback URL and payload are signed into the upload URL.
- **Printful HMAC-SHA256:** Used by Printful. Computes the SHA-256 HMAC over the raw body with the configured Printful webhook secret and compares it to `x-pf-webhook-signature`.

**Error handling:** All webhook handlers use try/catch with `captureError()` and return appropriate HTTP status codes. Failed webhooks are logged but don't crash the endpoint.

## Before Adding a New Webhook

1. Check this table first — the provider may already have a handler
2. Use the matching verification pattern for the provider
3. Add idempotency using `stripeWebhookEvents` (for Stripe) or `webhookEvents` (for other providers)
4. Webhook coordination state must be durable (database/Redis, not in-memory) per AGENTS.md guardrail #7
