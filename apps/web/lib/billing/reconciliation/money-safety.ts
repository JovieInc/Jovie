import 'server-only';
import { createHash } from 'node:crypto';
import type Stripe from 'stripe';
import { billingAuditLog } from '@/lib/db/schema/billing';
import { publicEnv } from '@/lib/env-public';
import { captureCriticalError } from '@/lib/error-tracking';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import { PRICE_MAPPING_COLLISIONS } from '@/lib/stripe/config';
import { getRegisteredEventTypes } from '@/lib/stripe/webhooks/registry';
import { REMEDIATION_FILED_EVENT } from '../sync-remediation-policy';

function alert(message: string, context: Record<string, unknown> = {}) {
  return captureCriticalError(message, new Error(message), {
    job: 'billing-reconciliation',
    ...context,
  });
}

export async function checkPriceMappingCollisions() {
  const count = PRICE_MAPPING_COLLISIONS.size;
  if (count) {
    await alert(
      'Stripe price configuration overlaps active and legacy offers',
      { count }
    );
  }
}

export async function checkWebhookCoverage(
  client: Pick<Stripe, 'webhookEndpoints'>
) {
  const origin = publicEnv.NEXT_PUBLIC_APP_URL;
  if (!origin || !URL.canParse(origin))
    return alert('Stripe webhook environment URL unavailable');
  const target = new URL('/api/stripe/webhooks', origin);
  const events = new Set<string>();
  let found = false;
  try {
    // The configured key scopes the listing to live or test mode. Auto-page it.
    for await (const endpoint of client.webhookEndpoints.list({ limit: 100 })) {
      const url = new URL(endpoint.url);
      if (
        endpoint.status !== 'enabled' ||
        url.origin !== target.origin ||
        url.pathname.replace(/\/$/, '') !== target.pathname
      )
        continue;
      found = true;
      for (const type of endpoint.enabled_events) events.add(type);
    }
  } catch {
    return alert(
      'Cannot read Stripe webhook endpoints. Check endpoint read permission.'
    );
  }
  if (!found)
    return alert('No enabled Stripe webhook endpoint for this environment');
  if (events.has('*')) return;
  const missing = getRegisteredEventTypes().filter(type => !events.has(type));
  if (missing.length)
    await alert('Stripe webhook missing events: ' + missing.join(', '), {
      missing,
    });
}

type Reader = Pick<Stripe, 'invoices' | 'invoicePayments'>;

async function fullyRefunded(client: Reader, invoice: Stripe.Invoice) {
  if (invoice.amount_paid === 0) return false;
  let total = 0;
  const seen = new Set<string>();
  for await (const entry of client.invoicePayments.list({
    invoice: invoice.id,
    status: 'paid',
    limit: 100,
    expand: [
      'data.payment.charge',
      'data.payment.payment_intent.latest_charge',
    ],
  })) {
    const intent = entry.payment.payment_intent;
    const charge =
      entry.payment.charge ??
      (typeof intent === 'object' && intent?.latest_charge);
    if (
      !charge ||
      typeof charge === 'string' ||
      seen.has(charge.id) ||
      !charge.paid ||
      charge.currency !== invoice.currency ||
      charge.amount_captured !== entry.amount_paid
    )
      throw new Error('Unverified invoice payment');
    if (!charge.refunded || charge.amount_refunded !== charge.amount_captured)
      return false;
    total += charge.amount_refunded;
    seen.add(charge.id);
  }
  if (total !== invoice.amount_paid)
    throw new Error('Incomplete invoice payments');
  return true;
}

// Atomic per-invoice receipt across overlapping runs. No provider identifiers
// in the alert. The receipt can be correlated by hashing the invoice locally.
async function reportOnce(invoice: string) {
  const fingerprint = createHash('sha256')
    .update('active-refund:' + invoice)
    .digest('hex')
    .slice(0, 32);
  await withSystemIngestionSession(async tx => {
    const inserted = await tx
      .insert(billingAuditLog)
      .values({
        id: fingerprint,
        eventType: REMEDIATION_FILED_EVENT,
        source: 'reconciliation',
        newState: { fingerprint },
        metadata: { action: 'active_subscription_fully_refunded' },
      })
      .onConflictDoNothing()
      .returning({ id: billingAuditLog.id });
    if (inserted.length)
      await alert(
        'Active subscription has a fully refunded latest paid invoice',
        { fingerprint }
      );
  });
}

export async function checkActiveRefunds(
  client: Reader,
  active: ReadonlySet<string>
) {
  let failures = 0;
  const pending = active.values();
  async function worker() {
    for (const subscription of pending) {
      try {
        const {
          data: [invoice],
        } = await client.invoices.list({
          subscription,
          status: 'paid',
          limit: 1,
        });
        if (invoice && (await fullyRefunded(client, invoice)))
          await reportOnce(invoice.id);
      } catch {
        failures++;
      }
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker));
  if (failures)
    await alert('Could not verify refunded payments for active subscriptions', {
      failures,
    });
}
