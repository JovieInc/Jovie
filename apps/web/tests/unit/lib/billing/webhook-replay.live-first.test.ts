import type { PGlite } from '@electric-sql/pglite';
import type { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  client: null as unknown as PGlite,
  db: null as unknown as ReturnType<typeof drizzle>,
  process: vi.fn(),
}));

vi.mock('@/lib/db', async () => {
  const pglite = await import('@electric-sql/pglite');
  const orm = await import('drizzle-orm/pglite');
  h.client = new pglite.PGlite();
  h.db = orm.drizzle(h.client);
  return { db: h.db };
});
vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: (operation: (tx: unknown) => unknown) =>
    operation(h.db),
}));
vi.mock('@/lib/stripe/webhooks/process-event', () => ({
  processStripeWebhookEvent: h.process,
}));
vi.mock('@/lib/merch/orders', () => ({
  handleMerchChargeRefunded: vi.fn(),
  handleMerchCheckoutCompleted: vi.fn(),
  handleMerchCheckoutPaymentFailed: vi.fn(),
}));

import { replayUnprocessedStripeWebhooks } from '@/lib/billing/webhook-replay';
import { stripeWebhookEvents } from '@/lib/db/schema/billing';

const now = new Date('2026-12-23T12:00:00.000Z');
const hoursAgo = (hours: number) =>
  new Date(now.getTime() - hours * 60 * 60 * 1000);

function stored(id: string, livemode: boolean | undefined, createdAt: Date) {
  const type = 'customer.subscription.updated';
  return {
    stripeEventId: id,
    type,
    createdAt,
    payload: {
      id,
      type,
      created: createdAt.getTime() / 1000,
      ...(livemode === undefined ? {} : { livemode }),
      data: { object: { id: `sub_${id}` } },
    },
  };
}

describe('stored Stripe event replay order', () => {
  beforeAll(async () => {
    await h.client.exec(`CREATE TABLE stripe_webhook_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      stripe_event_id text NOT NULL UNIQUE, type text NOT NULL,
      stripe_object_id text, user_clerk_id text, payload jsonb,
      processed_at timestamp, processed_by text,
      processing_started_at timestamp, stripe_created_at timestamp,
      created_at timestamp NOT NULL DEFAULT now(),
      reconciliation_status text, reconciliation_reason text,
      reconciliation_context jsonb, reconciliation_flagged_at timestamp,
      reconciled_at timestamp
    )`);
  });
  afterAll(async () => h.client.close());

  it('takes live events before an older test-mode backlog', async () => {
    await h.db
      .insert(stripeWebhookEvents)
      .values([
        ...Array.from({ length: 20 }, (_, index) =>
          stored(`evt_test_${index}`, false, hoursAgo(1_000 - index))
        ),
        stored('evt_live_newer', true, hoursAgo(3)),
        stored('evt_live_older', true, hoursAgo(5)),
        stored('evt_mode_unknown', undefined, hoursAgo(4)),
      ]);

    await replayUnprocessedStripeWebhooks(now, { limit: 4 });

    expect(h.process.mock.calls.map(([event]) => event.id)).toEqual([
      'evt_live_older',
      'evt_mode_unknown',
      'evt_live_newer',
      'evt_test_0',
    ]);
  });
});
