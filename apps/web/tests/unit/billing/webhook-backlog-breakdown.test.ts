import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockSelect = vi.hoisted(() => vi.fn());
const mockGroupBy = vi.hoisted(() => vi.fn());
const mockLoggerError = vi.hoisted(() => vi.fn());

vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: vi.fn((operation: (tx: unknown) => unknown) =>
    operation({ select: mockSelect })
  ),
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { error: mockLoggerError, warn: vi.fn(), info: vi.fn() },
}));

import {
  readUnprocessedWebhookBreakdown,
  summarizeUnprocessedWebhookRows,
} from '@/lib/billing/webhook-backlog-breakdown';

const OLD = '2026-11-01T00:00:00.000Z';
const MID = '2026-11-10T00:00:00.000Z';
const NEW = '2026-11-20T00:00:00.000Z';

function row(
  type: string | null,
  livemode: string | null,
  count: number | string,
  oldest: Date | string | null = MID,
  newest: Date | string | null = MID
) {
  return {
    type,
    livemode,
    count,
    oldestCreatedAt: oldest,
    newestCreatedAt: newest,
  };
}

describe('summarizeUnprocessedWebhookRows', () => {
  it('returns an empty breakdown for no rows', () => {
    expect(summarizeUnprocessedWebhookRows([])).toEqual({
      total: 0,
      livemode: { live: 0, test: 0, unknown: 0 },
      oldestCreatedAt: null,
      newestCreatedAt: null,
      typeCount: 0,
      types: [],
      omittedTypeCount: 0,
      omittedCount: 0,
    });
  });

  it('merges livemode groups per type, maps true, false and other values, and breaks count ties by name', () => {
    const result = summarizeUnprocessedWebhookRows([
      row('customer.subscription.created', 'false', '5', OLD, MID),
      row('customer.subscription.created', 'true', 1),
      row('customer.subscription.created', null, 2),
      row(
        'invoice.payment_succeeded',
        'false',
        7,
        new Date(MID),
        new Date(NEW)
      ),
      row('invoice.payment_succeeded', 'yes', 1),
      row(null, 'false', 1),
      row('charge.refunded', 'true', 0),
    ]);

    expect(result.total).toBe(17);
    expect(result.livemode).toEqual({ live: 1, test: 13, unknown: 3 });
    expect(result.oldestCreatedAt).toBe(OLD);
    expect(result.newestCreatedAt).toBe(NEW);
    expect(result.typeCount).toBe(3);
    expect(result.types).toEqual([
      {
        type: 'customer.subscription.created',
        count: 8,
        live: 1,
        test: 5,
        unknown: 2,
      },
      {
        type: 'invoice.payment_succeeded',
        count: 8,
        live: 0,
        test: 7,
        unknown: 1,
      },
      { type: 'unknown', count: 1, live: 0, test: 1, unknown: 0 },
    ]);
  });

  it('caps the types list but keeps every row in the totals', () => {
    const rows = Array.from({ length: 25 }, (_, i) =>
      row(`event.type_${String(i).padStart(2, '0')}`, 'false', 100 - i)
    );
    const result = summarizeUnprocessedWebhookRows(rows);

    expect(result.types).toHaveLength(20);
    expect(result.types[0]).toMatchObject({
      type: 'event.type_00',
      count: 100,
    });
    expect(result.typeCount).toBe(25);
    expect(result.omittedTypeCount).toBe(5);
    expect(result.omittedCount).toBe(76 + 77 + 78 + 79 + 80);
    expect(result.total).toBe(
      rows.reduce((sum, r) => sum + Number(r.count), 0)
    );
    expect(result.livemode.test).toBe(result.total);
  });

  it('exposes nothing beyond type, livemode counts and the time range', () => {
    const result = summarizeUnprocessedWebhookRows([row('a.b', 'true', 1)]);
    expect(Object.keys(result.types[0]).toSorted()).toEqual([
      'count',
      'live',
      'test',
      'type',
      'unknown',
    ]);
  });
});

describe('readUnprocessedWebhookBreakdown', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const where = vi.fn(() => ({ groupBy: mockGroupBy }));
    mockSelect.mockReturnValue({ from: vi.fn(() => ({ where })) });
  });

  it('runs one grouped select and summarizes it', async () => {
    mockGroupBy.mockResolvedValue([row('invoice.paid', 'false', 3)]);

    const result = await readUnprocessedWebhookBreakdown(new Date(NEW));

    expect(mockSelect).toHaveBeenCalledOnce();
    expect(mockGroupBy).toHaveBeenCalledOnce();
    expect(mockGroupBy.mock.calls[0]).toHaveLength(2);
    expect(result?.livemode).toEqual({ live: 0, test: 3, unknown: 0 });
  });

  it('returns null and logs when the read fails', async () => {
    mockGroupBy.mockRejectedValue(new Error('db down'));

    await expect(
      readUnprocessedWebhookBreakdown(new Date(NEW))
    ).resolves.toBeNull();
    expect(mockLoggerError).toHaveBeenCalledWith(
      '[billing-health] Unprocessed webhook breakdown failed',
      expect.any(Error)
    );
  });
});
