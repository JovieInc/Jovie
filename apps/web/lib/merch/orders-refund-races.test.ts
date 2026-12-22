// @vitest-environment node
/**
 * Refund races on a merch order against real Postgres (PGlite with every
 * production migration). Stripe leases per event, so a refund runs
 * concurrently with checkout completion and with fulfillment workers. The
 * interleavings come from scripts/formal/models/merch-order.tla.ts: each test
 * injects the concurrent step at the await where the model found the race.
 */
import type { PGlite } from '@electric-sql/pglite';
import type Stripe from 'stripe';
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
  kickQueue: vi.fn(),
  createDraftOrder: vi.fn(),
  confirmOrder: vi.fn(),
  refreshMerchRank: vi.fn(),
  captureCriticalError: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  get db() {
    return hoisted.db;
  },
}));
vi.mock('@/lib/cron/kick-queue', () => ({ kickQueue: hoisted.kickQueue }));
vi.mock('@/lib/printful/client', () => ({
  createDraftOrder: hoisted.createDraftOrder,
  confirmOrder: hoisted.confirmOrder,
  isPrintfulConfigured: () => true,
}));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: hoisted.captureCriticalError,
}));
vi.mock('./first-sale-text', () => ({
  isPriorMerchSaleStatus: () => false,
  notifyFirstMerchSaleBestEffort: vi.fn(),
}));
vi.mock('./safety', () => ({
  assertMerchCardCheckoutSellable: vi.fn(),
  assertMerchOrderSellable: vi.fn(),
  getMerchCardSellability: () => ({ sellable: true, reasons: [] }),
  getMerchOrderSellability: () => ({ sellable: true, reasons: [] }),
}));
vi.mock('./service', () => ({
  refreshMerchRank: hoisted.refreshMerchRank,
  resolveVariantId: vi.fn(),
}));
vi.mock('./printful-order-input', () => ({
  buildPrintfulOrderInput: () => ({}),
}));

import {
  createMigratedPglite,
  insertRow,
} from '@/tests/helpers/ledger-race-pglite';
import {
  handleMerchChargeRefunded,
  handleMerchCheckoutCompleted,
  processMerchFulfillmentJobs,
} from './orders';

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const CARD_ID = '22222222-2222-4222-8222-222222222222';
const PROFILE_ID = '33333333-3333-4333-8333-333333333333';
const ADDRESS = {
  name: 'Buyer',
  line1: '1 Main St',
  line2: null,
  city: 'Los Angeles',
  state: 'CA',
  postalCode: '90001',
  country: 'US',
  phone: null,
};

let client: PGlite;

beforeAll(async () => {
  const migrated = await createMigratedPglite();
  client = migrated.client;
  hoisted.db = migrated.db;
}, 280_000);

afterAll(async () => client.close());

async function seed(
  order: Record<string, unknown>,
  job?: Record<string, unknown>
) {
  await client.exec(`
    DELETE FROM merch_fulfillment_jobs;
    DELETE FROM merch_payout_ledger_entries;
    DELETE FROM merch_orders;
    DELETE FROM merch_cards;`);
  await insertRow(client, 'merch_cards', {
    id: CARD_ID,
    creator_profile_id: PROFILE_ID,
    status: 'live',
  });
  await insertRow(client, 'merch_orders', {
    id: ORDER_ID,
    creator_profile_id: PROFILE_ID,
    merch_card_id: CARD_ID,
    quantity: 1,
    subtotal_cents: 4000,
    total_cents: 4500,
    ...order,
  });
  if (job) {
    await insertRow(client, 'merch_fulfillment_jobs', {
      merch_order_id: ORDER_ID,
      ...job,
    });
  }
}

const PAID_ORDER = {
  status: 'paid',
  stripe_payment_intent_id: 'pi_1',
  shipping_address: ADDRESS,
};

async function order() {
  const { rows } = await client.query<{
    status: string;
    error: string | null;
    stripe_payment_intent_id: string | null;
  }>(
    'SELECT status, error, stripe_payment_intent_id FROM merch_orders WHERE id = $1',
    [ORDER_ID]
  );
  return rows[0];
}
async function jobs() {
  const { rows } = await client.query<{ status: string }>(
    'SELECT status FROM merch_fulfillment_jobs'
  );
  return rows;
}
async function liveLedgerRows() {
  const { rows } = await client.query(
    "SELECT id FROM merch_payout_ledger_entries WHERE payout_status <> 'reversed'"
  );
  return rows.length;
}

function session(): Stripe.Checkout.Session {
  return {
    id: 'cs_1',
    metadata: { merch_order_id: ORDER_ID },
    payment_status: 'paid',
    payment_intent: 'pi_1',
    customer_details: { email: 'buyer@example.com', name: 'Buyer' },
    customer_email: null,
    shipping_details: {
      name: 'Buyer',
      address: {
        line1: '1 Main St',
        line2: null,
        city: 'Los Angeles',
        state: 'CA',
        postal_code: '90001',
        country: 'US',
      },
    },
  } as unknown as Stripe.Checkout.Session;
}

/** A full refund; Stripe copies the PaymentIntent metadata onto the charge. */
function fullRefund(): Stripe.Charge {
  return {
    id: 'ch_1',
    payment_intent: 'pi_1',
    amount: 4500,
    amount_refunded: 4500,
    refunded: true,
    metadata: { merch_order_id: ORDER_ID, source: 'merch_checkout' },
  } as unknown as Stripe.Charge;
}

async function makeJobsDue() {
  await client.exec(
    "UPDATE merch_fulfillment_jobs SET next_run_at = now() - interval '1 minute'"
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  hoisted.refreshMerchRank.mockResolvedValue(undefined);
  hoisted.createDraftOrder.mockResolvedValue({ id: 900, status: 'draft' });
  hoisted.confirmOrder.mockResolvedValue({ id: 900, status: 'pending' });
});

describe('merch refund ordering', () => {
  it('honours a refund handled before checkout completion', async () => {
    await seed({ status: 'checkout_created' });

    await handleMerchChargeRefunded(fullRefund());
    await handleMerchCheckoutCompleted(session());

    expect((await order()).status).toBe('refunded');
    expect(await jobs()).toEqual([]);
    expect(await liveLedgerRows()).toBe(0);
    expect(hoisted.kickQueue).not.toHaveBeenCalled();
  });

  it('keeps a refund that lands between the ledger write and the paid write', async () => {
    await seed({ status: 'checkout_created' });
    let refunded = false;
    hoisted.refreshMerchRank.mockImplementation(async () => {
      if (refunded) return;
      refunded = true;
      await handleMerchChargeRefunded(fullRefund());
    });

    await handleMerchCheckoutCompleted(session());

    expect((await order()).status).toBe('refunded');
    expect(await liveLedgerRows()).toBe(0);
    expect(await jobs()).toEqual([]);
    expect(hoisted.kickQueue).not.toHaveBeenCalled();
  });

  it('queues fulfillment only after the order is paid', async () => {
    await seed({ status: 'checkout_created' });
    let jobsWhileUnpaid: unknown[] | null = null;
    hoisted.refreshMerchRank.mockImplementation(async () => {
      jobsWhileUnpaid = await jobs();
    });

    await handleMerchCheckoutCompleted(session());

    expect(jobsWhileUnpaid).toEqual([]);
    expect((await order()).status).toBe('paid');
    expect(await jobs()).toEqual([{ status: 'queued' }]);
  });
});

describe('merch fulfillment never ships a refunded order', () => {
  it('a worker that finds the order refunded closes the job and leaves the refund', async () => {
    await seed(PAID_ORDER, { status: 'queued' });
    await handleMerchChargeRefunded(fullRefund());

    await processMerchFulfillmentJobs();
    await makeJobsDue();
    await processMerchFulfillmentJobs();

    expect((await order()).status).toBe('refunded');
    expect(hoisted.createDraftOrder).not.toHaveBeenCalled();
    expect(hoisted.confirmOrder).not.toHaveBeenCalled();
    expect(await jobs()).toEqual([{ status: 'blocked' }]);
  });

  it('a refund during draft creation wins and the draft is never confirmed', async () => {
    await seed(PAID_ORDER, { status: 'queued' });
    hoisted.createDraftOrder.mockImplementation(async () => {
      await handleMerchChargeRefunded(fullRefund());
      return { id: 900, status: 'draft' };
    });

    await processMerchFulfillmentJobs();
    await makeJobsDue();
    await processMerchFulfillmentJobs();

    expect((await order()).status).toBe('refunded');
    expect(hoisted.confirmOrder).not.toHaveBeenCalled();
  });

  it('a refund during the confirm call stays refunded and raises an alert', async () => {
    await seed(PAID_ORDER, { status: 'queued' });
    hoisted.confirmOrder.mockImplementation(async () => {
      await handleMerchChargeRefunded(fullRefund());
      return { id: 900, status: 'pending' };
    });

    await processMerchFulfillmentJobs();

    const row = await order();
    expect(row.status).toBe('refunded');
    expect(row.error).toContain('cancel it at Printful');
    expect(hoisted.captureCriticalError).toHaveBeenCalled();
  });
});

describe('merch fulfillment job leases', () => {
  it('reclaims a job left running by a crashed worker once its lease expires', async () => {
    await seed(PAID_ORDER, {
      status: 'running',
      locked_at: new Date(Date.now() - 20 * 60_000).toISOString(),
      locked_by: 'process-merch-fulfillment:crashed',
    });

    const result = await processMerchFulfillmentJobs();

    expect(result.processed).toBe(1);
    expect(hoisted.confirmOrder).toHaveBeenCalledTimes(1);
    expect((await order()).status).toBe('submitted_to_printful');
    expect(await jobs()).toEqual([{ status: 'succeeded' }]);
  });

  it('leaves a running job alone while its lease is live', async () => {
    await seed(PAID_ORDER, {
      status: 'running',
      locked_at: new Date().toISOString(),
      locked_by: 'process-merch-fulfillment:live',
    });

    const result = await processMerchFulfillmentJobs();

    expect(result.processed).toBe(0);
    expect(hoisted.createDraftOrder).not.toHaveBeenCalled();
  });

  it('fences a stalled worker out after its job was reclaimed', async () => {
    await seed(PAID_ORDER, { status: 'queued' });
    let nested = false;
    hoisted.createDraftOrder.mockImplementation(async () => {
      if (!nested) {
        nested = true;
        // The first worker stalls past its lease; another run reclaims the job
        // and finishes the order.
        await client.exec(
          "UPDATE merch_fulfillment_jobs SET locked_at = now() - interval '20 minutes'"
        );
        await processMerchFulfillmentJobs();
      }
      return { id: 900, status: 'draft' };
    });

    await processMerchFulfillmentJobs();

    expect((await order()).status).toBe('submitted_to_printful');
    expect(hoisted.confirmOrder).toHaveBeenCalledTimes(1);
    expect(await jobs()).toEqual([{ status: 'succeeded' }]);
  });
});
