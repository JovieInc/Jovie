import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockSelect = vi.hoisted(() => vi.fn());
const mockUpdate = vi.hoisted(() => vi.fn());
const mockProcessStripeWebhookEvent = vi.hoisted(() => vi.fn());
const mockMerchCheckout = vi.hoisted(() => vi.fn());
const mockMerchRefund = vi.hoisted(() => vi.fn());
const mockMerchPaymentFailed = vi.hoisted(() => vi.fn());
const mockCaptureCriticalError = vi.hoisted(() => vi.fn());

vi.mock('@/lib/db', () => ({
  db: { select: mockSelect, update: mockUpdate },
}));
vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: vi.fn((operation: (tx: unknown) => unknown) =>
    operation({ select: mockSelect, update: mockUpdate })
  ),
}));
vi.mock('@/lib/stripe/webhooks/process-event', () => ({
  processStripeWebhookEvent: mockProcessStripeWebhookEvent,
}));
vi.mock('@/lib/merch/orders', () => ({
  handleMerchChargeRefunded: mockMerchRefund,
  handleMerchCheckoutCompleted: mockMerchCheckout,
  handleMerchCheckoutPaymentFailed: mockMerchPaymentFailed,
}));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mockCaptureCriticalError,
}));
vi.mock('@/lib/utils/logger', () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

import {
  parseStoredEvent,
  replayUnprocessedStripeWebhooks,
} from '@/lib/billing/webhook-replay';
import { StripeReconciliationRequiredError } from '@/lib/stripe/webhooks/reconciliation';

const now = new Date('2026-10-04T12:00:00.000Z');

function selectRows(rows: unknown[]) {
  return {
    from: () => ({
      where: () => ({
        orderBy: () => ({ limit: () => Promise.resolve(rows) }),
      }),
    }),
  };
}

function updateReturning(rows: { id: string }[]) {
  return {
    set: () => ({
      where: () => ({ returning: () => Promise.resolve(rows) }),
    }),
  };
}

function updateWithoutReturning() {
  return {
    set: () => ({ where: () => Promise.resolve() }),
  };
}

function candidate(id: string, type: string, object: Record<string, unknown>) {
  return {
    id: 'row_1',
    stripeEventId: id,
    type,
    stripeCreatedAt: new Date('2026-10-01T00:00:00.000Z'),
    payload: {
      id,
      type,
      created: 1_759_276_800,
      data: { object },
    },
  };
}

describe('parseStoredEvent', () => {
  it('rejects payload identity that does not match the durable row', () => {
    expect(
      parseStoredEvent({
        stripeEventId: 'evt_expected',
        type: 'customer.subscription.updated',
        stripeCreatedAt: now,
        payload: {
          id: 'evt_other',
          type: 'customer.subscription.updated',
          data: { object: {} },
        },
      })
    ).toBeNull();
  });
});

describe('replayUnprocessedStripeWebhooks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelect.mockReset();
    mockUpdate.mockReset();
    mockProcessStripeWebhookEvent.mockReset();
    mockProcessStripeWebhookEvent.mockResolvedValue(undefined);
    mockMerchCheckout.mockResolvedValue(undefined);
    mockMerchRefund.mockResolvedValue(undefined);
  });

  it('re-drives a stored event through the canonical processor and marks it', async () => {
    mockSelect.mockReturnValueOnce(
      selectRows([
        candidate('evt_sub', 'customer.subscription.updated', {
          id: 'sub_1',
        }),
      ])
    );
    mockUpdate
      .mockReturnValueOnce(updateReturning([{ id: 'row_1' }]))
      .mockReturnValueOnce(updateReturning([{ id: 'row_1' }]));

    const summary = await replayUnprocessedStripeWebhooks(now);

    expect(summary).toEqual({
      processed: 1,
      blocked: [],
      failed: [],
      needsReconciliation: [],
      testModeOrphans: [],
    });
    expect(mockProcessStripeWebhookEvent).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'evt_sub' }),
      new Date(1_759_276_800 * 1000)
    );
  });

  it('routes stored merch checkout through the merch processor', async () => {
    mockSelect.mockReturnValueOnce(
      selectRows([
        candidate('evt_merch', 'checkout.session.completed', {
          id: 'cs_1',
          metadata: { merch_order_id: 'order_1' },
        }),
      ])
    );
    mockUpdate
      .mockReturnValueOnce(updateReturning([{ id: 'row_1' }]))
      .mockReturnValueOnce(updateReturning([{ id: 'row_1' }]));

    const summary = await replayUnprocessedStripeWebhooks(now);

    expect(summary.processed).toBe(1);
    expect(mockMerchCheckout).toHaveBeenCalledOnce();
    expect(mockProcessStripeWebhookEvent).not.toHaveBeenCalled();
  });

  it('records a reason instead of allowing replay to mutate Stripe', async () => {
    mockSelect.mockReturnValueOnce(
      selectRows([
        candidate('evt_refund', 'charge.refunded', {
          id: 'ch_1',
          payment_intent: null,
        }),
      ])
    );
    mockUpdate
      .mockReturnValueOnce(updateReturning([{ id: 'row_1' }]))
      .mockReturnValueOnce(updateWithoutReturning());

    const summary = await replayUnprocessedStripeWebhooks(now);

    expect(summary.processed).toBe(0);
    expect(summary.failed).toEqual([]);
    expect(summary.blocked).toEqual([
      expect.objectContaining({
        stripeEventId: 'evt_refund',
        reason: expect.stringContaining('Stripe Dashboard'),
      }),
    ]);
    expect(mockProcessStripeWebhookEvent).not.toHaveBeenCalled();
  });

  it('keeps a failed processor event unprocessed and records the reason', async () => {
    mockSelect.mockReturnValueOnce(
      selectRows([
        candidate('evt_failed', 'invoice.payment_failed', { id: 'in_1' }),
      ])
    );
    mockUpdate
      .mockReturnValueOnce(updateReturning([{ id: 'row_1' }]))
      .mockReturnValueOnce(updateWithoutReturning());
    mockProcessStripeWebhookEvent.mockRejectedValue(
      new Error('billing write failed')
    );

    const summary = await replayUnprocessedStripeWebhooks(now);

    expect(summary).toMatchObject({
      processed: 0,
      blocked: [],
      failed: [
        {
          stripeEventId: 'evt_failed',
          type: 'invoice.payment_failed',
          reason: 'billing write failed',
        },
      ],
    });
  });

  it('makes progress past a full batch of blocked events on the next run', async () => {
    // Execute the real Drizzle selection and compare-and-set statements against
    // an isolated SQL fixture. These statements use SQL shared by SQLite/Postgres;
    // handlers stay mocked, and no network or production database is involved.
    const fixture = new DatabaseSync(':memory:');
    fixture.exec(`CREATE TABLE stripe_webhook_events (
      id TEXT PRIMARY KEY, stripe_event_id TEXT, type TEXT, payload TEXT,
      stripe_created_at TEXT, created_at TEXT, processed_at TEXT,
      processing_started_at TEXT, reconciliation_status TEXT,
      reconciliation_reason TEXT, reconciliation_context TEXT,
      reconciliation_flagged_at TEXT, reconciled_at TEXT
    )`);
    try {
      const insert = fixture.prepare(
        'INSERT INTO stripe_webhook_events (id, stripe_event_id, type, payload, stripe_created_at, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (let index = 0; index < 11; index++) {
        const blocked = index < 10;
        const row = candidate(
          `evt_${index}`,
          blocked ? 'charge.dispute.created' : 'customer.subscription.updated',
          { id: blocked ? `dp_${index}` : 'sub_recoverable' }
        );
        insert.run(
          `row_${index}`,
          row.stripeEventId,
          row.type,
          JSON.stringify(row.payload),
          row.stripeCreatedAt.toISOString(),
          new Date(now.getTime() - (24 * 60 - index) * 60_000).toISOString()
        );
      }
      const database = drizzle(async (query, params) => {
        const statement = fixture.prepare(query);
        statement.setReturnArrays(true);
        const bindings = Object.fromEntries(
          params.map((value, index) => [`$${index + 1}`, value])
        );
        return { rows: statement.all(bindings).map(row => Object.values(row)) };
      });
      mockSelect.mockImplementation(database.select.bind(database));
      mockUpdate.mockImplementation(database.update.bind(database));

      const first = await replayUnprocessedStripeWebhooks(now);
      expect(first.processed).toBe(0);
      expect(first.blocked).toHaveLength(10);
      const second = await replayUnprocessedStripeWebhooks(now);

      expect(second.processed).toBe(1);
      expect(second.blocked).toEqual([]);
      expect(mockProcessStripeWebhookEvent).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: 'evt_10' }),
        expect.any(Date)
      );
      expect(
        fixture
          .prepare(
            'SELECT processed_at FROM stripe_webhook_events WHERE id = ?'
          )
          .get('row_10')
      ).toMatchObject({ processed_at: expect.any(String) });
      expect(
        fixture
          .prepare(
            'SELECT count(*) AS remaining FROM stripe_webhook_events WHERE processed_at IS NULL'
          )
          .get()
      ).toMatchObject({ remaining: 10 });
      const retry = await replayUnprocessedStripeWebhooks(
        new Date(now.getTime() + 24 * 60 * 60 * 1000)
      );
      expect(retry.blocked).toHaveLength(10);
      expect(retry.processed).toBe(0);
      expect(mockProcessStripeWebhookEvent).toHaveBeenCalledOnce();
    } finally {
      fixture.close();
    }
  });
  it('keeps an unmapped-price event queued for reconciliation, then applies it once mapped', async () => {
    // Real Drizzle statements against an isolated SQL fixture (see above).
    const fixture = new DatabaseSync(':memory:');
    fixture.exec(`CREATE TABLE stripe_webhook_events (
      id TEXT PRIMARY KEY, stripe_event_id TEXT, type TEXT, payload TEXT,
      stripe_created_at TEXT, created_at TEXT, processed_at TEXT,
      processing_started_at TEXT, reconciliation_status TEXT,
      reconciliation_reason TEXT, reconciliation_context TEXT,
      reconciliation_flagged_at TEXT, reconciled_at TEXT
    )`);
    try {
      const row = candidate('evt_unmapped', 'customer.subscription.updated', {
        id: 'sub_unmapped',
      });
      fixture
        .prepare(
          'INSERT INTO stripe_webhook_events (id, stripe_event_id, type, payload, stripe_created_at, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(
          'row_1',
          row.stripeEventId,
          row.type,
          JSON.stringify(row.payload),
          row.stripeCreatedAt.toISOString(),
          new Date(now.getTime() - 24 * 60 * 60_000).toISOString()
        );
      const database = drizzle(async (query, params) => {
        const statement = fixture.prepare(query);
        statement.setReturnArrays(true);
        const bindings = Object.fromEntries(
          params.map((value, index) => [`$${index + 1}`, value])
        );
        return { rows: statement.all(bindings).map(r => Object.values(r)) };
      });
      mockSelect.mockImplementation(database.select.bind(database));
      mockUpdate.mockImplementation(database.update.bind(database));
      const readRow = () =>
        fixture
          .prepare(
            'SELECT processed_at, reconciliation_status, reconciliation_reason, reconciled_at FROM stripe_webhook_events WHERE id = ?'
          )
          .get('row_1');

      mockProcessStripeWebhookEvent.mockRejectedValueOnce(
        new StripeReconciliationRequiredError(
          'unknown_price_id',
          'Unknown price ID: price_unmapped',
          { priceIds: ['price_unmapped'] }
        )
      );
      const blocked = await replayUnprocessedStripeWebhooks(now);

      expect(blocked).toMatchObject({
        processed: 0,
        failed: [],
        needsReconciliation: [{ stripeEventId: 'evt_unmapped' }],
      });
      expect(readRow()).toMatchObject({
        processed_at: null,
        reconciliation_status: 'needs_reconciliation',
        reconciliation_reason: 'unknown_price_id',
      });
      expect(mockCaptureCriticalError).toHaveBeenCalledWith(
        'Stripe event needs reconciliation',
        expect.any(StripeReconciliationRequiredError),
        expect.objectContaining({ stripeEventId: 'evt_unmapped' })
      );

      // Price mapped: the next run after the lease expires applies it once.
      const later = new Date(now.getTime() + 11 * 60_000);
      const applied = await replayUnprocessedStripeWebhooks(later);
      expect(applied.processed).toBe(1);
      expect(readRow()).toMatchObject({
        processed_at: expect.any(String),
        reconciliation_status: 'reconciled',
        reconciled_at: expect.any(String),
      });
      const again = await replayUnprocessedStripeWebhooks(
        new Date(later.getTime() + 11 * 60_000)
      );
      expect(again.processed).toBe(0);
      expect(mockProcessStripeWebhookEvent).toHaveBeenCalledTimes(2);
    } finally {
      fixture.close();
    }
  });
});

describe('replayUnprocessedStripeWebhooks events with no owner here (JOV-14727)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelect.mockReset();
    mockUpdate.mockReset();
    mockProcessStripeWebhookEvent.mockReset();
  });

  // Real Drizzle statements against an isolated SQL fixture, as above.
  function fixtureWith(livemode: boolean | undefined) {
    const fixture = new DatabaseSync(':memory:');
    fixture.exec(`CREATE TABLE stripe_webhook_events (
      id TEXT PRIMARY KEY, stripe_event_id TEXT, type TEXT, payload TEXT,
      stripe_created_at TEXT, created_at TEXT, processed_at TEXT,
      processing_started_at TEXT, reconciliation_status TEXT,
      reconciliation_reason TEXT, reconciliation_context TEXT,
      reconciliation_flagged_at TEXT, reconciled_at TEXT
    )`);
    const row = candidate('evt_orphan', 'customer.subscription.deleted', {
      id: 'sub_orphan',
    });
    const payload =
      livemode === undefined ? row.payload : { ...row.payload, livemode };
    fixture
      .prepare(
        'INSERT INTO stripe_webhook_events (id, stripe_event_id, type, payload, stripe_created_at, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(
        'row_1',
        row.stripeEventId,
        row.type,
        JSON.stringify(payload),
        row.stripeCreatedAt.toISOString(),
        new Date(now.getTime() - 24 * 60 * 60_000).toISOString()
      );
    const database = drizzle(async (query, params) => {
      const statement = fixture.prepare(query);
      statement.setReturnArrays(true);
      const bindings = Object.fromEntries(
        params.map((value, index) => [`$${index + 1}`, value])
      );
      return { rows: statement.all(bindings).map(r => Object.values(r)) };
    });
    mockSelect.mockImplementation(database.select.bind(database));
    mockUpdate.mockImplementation(database.update.bind(database));
    const readRow = () =>
      fixture
        .prepare(
          'SELECT processed_at, processing_started_at, reconciliation_status, reconciliation_reason, reconciliation_context FROM stripe_webhook_events WHERE id = ?'
        )
        .get('row_1');
    return { fixture, readRow };
  }

  function ownerNotFound() {
    return new StripeReconciliationRequiredError(
      'owner_not_found',
      'Failed to downgrade user: User not found',
      { subscriptionId: 'sub_orphan' }
    );
  }

  it('closes a test-mode orphan so it no longer fails every reconciliation run', async () => {
    const { fixture, readRow } = fixtureWith(false);
    try {
      mockProcessStripeWebhookEvent.mockRejectedValueOnce(ownerNotFound());

      const summary = await replayUnprocessedStripeWebhooks(now);

      expect(summary).toMatchObject({
        processed: 0,
        failed: [],
        needsReconciliation: [],
        testModeOrphans: [{ stripeEventId: 'evt_orphan' }],
      });
      const row = readRow() as Record<string, unknown>;
      expect(row).toMatchObject({
        processed_at: expect.any(String),
        processing_started_at: null,
        reconciliation_status: null,
        reconciliation_reason: 'test_mode_orphan',
      });
      expect(JSON.parse(String(row.reconciliation_context))).toMatchObject({
        cause: 'owner_not_found',
        disposition: 'test_mode_orphan',
        livemode: false,
      });
      expect(mockCaptureCriticalError).not.toHaveBeenCalled();

      // Closed for good: a later run has nothing left to re-drive.
      const later = await replayUnprocessedStripeWebhooks(
        new Date(now.getTime() + 24 * 60 * 60_000)
      );
      expect(later.testModeOrphans).toEqual([]);
      expect(mockProcessStripeWebhookEvent).toHaveBeenCalledOnce();
    } finally {
      fixture.close();
    }
  });

  it.each([
    ['livemode', true],
    ['unknown mode', undefined],
  ] as const)(
    'keeps a %s event unprocessed and flagged for reconciliation',
    async (_label, livemode) => {
      const { fixture, readRow } = fixtureWith(livemode);
      try {
        mockProcessStripeWebhookEvent.mockRejectedValueOnce(ownerNotFound());

        const summary = await replayUnprocessedStripeWebhooks(now);

        expect(summary).toMatchObject({
          processed: 0,
          testModeOrphans: [],
          needsReconciliation: [{ stripeEventId: 'evt_orphan' }],
        });
        expect(readRow()).toMatchObject({
          processed_at: null,
          reconciliation_status: 'needs_reconciliation',
          reconciliation_reason: 'owner_not_found',
        });
      } finally {
        fixture.close();
      }
    }
  );
});

describe('replayUnprocessedStripeWebhooks async merch payment routing (JOV-12769)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelect.mockReset();
    mockUpdate.mockReset();
    mockProcessStripeWebhookEvent.mockReset();
    mockProcessStripeWebhookEvent.mockResolvedValue(undefined);
    mockMerchCheckout.mockResolvedValue(undefined);
    mockMerchRefund.mockResolvedValue(undefined);
    mockMerchPaymentFailed.mockResolvedValue(undefined);
  });

  it('routes a stored async payment success through the merch checkout handler', async () => {
    mockSelect.mockReturnValueOnce(
      selectRows([
        candidate(
          'evt_async_paid',
          'checkout.session.async_payment_succeeded',
          {
            id: 'cs_1',
            metadata: { merch_order_id: 'order_1' },
          }
        ),
      ])
    );
    mockUpdate
      .mockReturnValueOnce(updateReturning([{ id: 'row_1' }]))
      .mockReturnValueOnce(updateReturning([{ id: 'row_1' }]));

    const summary = await replayUnprocessedStripeWebhooks(now);

    expect(summary.processed).toBe(1);
    expect(mockMerchCheckout).toHaveBeenCalledTimes(1);
    expect(mockMerchPaymentFailed).not.toHaveBeenCalled();
    expect(mockProcessStripeWebhookEvent).not.toHaveBeenCalled();
  });

  it('routes a stored async payment failure through the merch payment-failed handler', async () => {
    mockSelect.mockReturnValueOnce(
      selectRows([
        candidate('evt_async_failed', 'checkout.session.async_payment_failed', {
          id: 'cs_1',
          metadata: { merch_order_id: 'order_1' },
        }),
      ])
    );
    mockUpdate
      .mockReturnValueOnce(updateReturning([{ id: 'row_1' }]))
      .mockReturnValueOnce(updateReturning([{ id: 'row_1' }]));

    const summary = await replayUnprocessedStripeWebhooks(now);

    expect(summary.processed).toBe(1);
    expect(mockMerchPaymentFailed).toHaveBeenCalledTimes(1);
    expect(mockMerchCheckout).not.toHaveBeenCalled();
    expect(mockProcessStripeWebhookEvent).not.toHaveBeenCalled();
  });
});
