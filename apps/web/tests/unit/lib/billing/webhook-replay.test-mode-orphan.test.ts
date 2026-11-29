/**
 * Replay of stored Stripe events whose owner does not exist in this database
 * (JOV-14727, JOV-7558). Split from webhook-replay.test.ts for the file-size
 * guard; mocks match that file.
 */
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

import { replayUnprocessedStripeWebhooks } from '@/lib/billing/webhook-replay';
import { StripeReconciliationRequiredError } from '@/lib/stripe/webhooks/reconciliation';

const now = new Date('2026-10-04T12:00:00.000Z');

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
