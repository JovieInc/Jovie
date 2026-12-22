// @vitest-environment node
/**
 * Tip refunds against real Postgres (PGlite with every production migration).
 * Stripe does not order events: charge.refunded can arrive before
 * checkout.session.completed, completion can be redelivered after the refund,
 * and partial refunds arrive as cumulative snapshots. Cases mirror the tips
 * flow of scripts/formal/models/refund-ordering.tla.ts.
 */
import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const hoisted = vi.hoisted(() => ({
  db: null as unknown,
  constructEvent: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  get db() {
    return hoisted.db;
  },
  applyRlsTransactionUser: vi.fn(),
}));
vi.mock('@/lib/env-server', () => ({
  env: { STRIPE_WEBHOOK_SECRET_TIPS: 'whsec_tips' },
}));
vi.mock('@/lib/error-tracking', () => ({ captureCriticalError: vi.fn() }));
vi.mock('@/lib/services/tips/process-tip-completed', () => ({
  processTipCompleted: vi.fn().mockResolvedValue({ errors: [] }),
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: { webhooks: { constructEvent: hoisted.constructEvent } },
}));

import { POST } from '@/app/api/webhooks/stripe-tips/route';
import {
  createMigratedPglite,
  insertRow,
} from '@/tests/helpers/ledger-race-pglite';

const PROFILE_ID = '44444444-4444-4444-8444-444444444444';
let client: PGlite;

beforeAll(async () => {
  const migrated = await createMigratedPglite();
  client = migrated.client;
  hoisted.db = migrated.db;
  await insertRow(client, 'creator_profiles', { id: PROFILE_ID });
}, 280_000);

afterAll(async () => client.close());

beforeEach(async () => {
  vi.clearAllMocks();
  await client.exec('DELETE FROM tips');
});

const TIP_METADATA = {
  handle: 'artist',
  profile_id: PROFILE_ID,
  platform_fee_cents: '50',
  source: 'tip_checkout',
};

async function deliver(type: string, object: Record<string, unknown>) {
  hoisted.constructEvent.mockReturnValue({
    id: `evt_${randomUUID()}`,
    created: Math.floor(Date.now() / 1000),
    type,
    data: { object },
  });
  const response = await POST(
    new Request('https://example.com/api/webhooks/stripe-tips', {
      method: 'POST',
      body: '{}',
      headers: { 'stripe-signature': 'sig_test' },
    }) as never
  );
  expect(response.status).toBe(200);
}

const completed = () =>
  deliver('checkout.session.completed', {
    id: 'cs_tip_1',
    payment_intent: 'pi_tip_1',
    amount_total: 1000,
    metadata: TIP_METADATA,
    customer_details: { email: null, name: null },
  });

const refunded = (amountRefunded: number) =>
  deliver('charge.refunded', {
    id: 'ch_tip_1',
    payment_intent: 'pi_tip_1',
    amount: 1000,
    amount_refunded: amountRefunded,
    refunded: amountRefunded >= 1000,
    metadata: TIP_METADATA,
  });

async function tipStatus() {
  const { rows } = await client.query<{ status: string }>(
    "SELECT status FROM tips WHERE payment_intent_id = 'pi_tip_1'"
  );
  return rows.map(row => row.status);
}

describe('tip refunds in any event order', () => {
  it('a full refund delivered before checkout completion leaves the tip refunded', async () => {
    await refunded(1000);
    await completed();
    await completed(); // Stripe redelivery

    expect(await tipStatus()).toEqual(['refunded']);
  });

  it('a full refund after completion marks the tip refunded', async () => {
    await completed();
    await refunded(1000);
    await completed();

    expect(await tipStatus()).toEqual(['refunded']);
  });

  it('a partial refund is recorded without marking the tip refunded', async () => {
    await completed();
    await refunded(400);

    expect(await tipStatus()).toEqual(['completed']);
    const { rows } = await client.query<{ metadata: Record<string, unknown> }>(
      "SELECT metadata FROM tips WHERE payment_intent_id = 'pi_tip_1'"
    );
    expect(rows[0].metadata).toMatchObject({
      refund: { amountRefundedCents: 400, amountCents: 1000 },
    });
  });

  it('a stale partial snapshot delivered after the full refund keeps it refunded', async () => {
    await completed();
    await refunded(1000);
    await refunded(400);

    expect(await tipStatus()).toEqual(['refunded']);
  });
});
