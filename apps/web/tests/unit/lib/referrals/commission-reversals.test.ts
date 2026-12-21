import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockDbInsert, mockDbUpdate } = vi.hoisted(() => ({
  mockDbInsert: vi.fn(),
  mockDbUpdate: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  db: { select: vi.fn(), insert: mockDbInsert, update: mockDbUpdate },
}));
vi.mock('@/lib/db/schema/referrals', () => ({
  referralCommissions: {
    stripeInvoiceId: 'referralCommissions.stripeInvoiceId',
    status: 'referralCommissions.status',
  },
  referralCommissionReversals: {
    stripeInvoiceId: 'referralCommissionReversals.stripeInvoiceId',
  },
}));
vi.mock('@/lib/utils/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('drizzle-orm', () => ({
  and: vi.fn((...args: unknown[]) => ({ _type: 'and', args })),
  eq: vi.fn((a: unknown, b: unknown) => ({ _type: 'eq', a, b })),
  ne: vi.fn((a: unknown, b: unknown) => ({ _type: 'ne', a, b })),
}));

beforeEach(() => {
  vi.clearAllMocks();
  // The reversal record is written first and is idempotent per invoice.
  mockDbInsert.mockReturnValue({
    values: vi.fn().mockReturnValue({
      onConflictDoNothing: vi.fn().mockResolvedValue(undefined),
    }),
  });
});

describe('reverseReferralCommission', () => {
  it('cancels only the reversed invoice and preserves amount and payout audit fields on replay', async () => {
    const rows = [
      {
        invoice: 'in_refund',
        status: 'paid',
        amountCents: 999,
        paidAt: new Date('2026-09-01'),
      },
      {
        invoice: 'in_other',
        status: 'approved',
        amountCents: 777,
        paidAt: null,
      },
    ];
    const where = vi.fn(async (condition: { a: string; b: string }) => {
      expect(condition.a).toBe('referralCommissions.stripeInvoiceId');
      for (const row of rows)
        if (row.invoice === condition.b) row.status = 'cancelled';
    });
    const set = vi.fn().mockReturnValue({ where });
    mockDbUpdate.mockReturnValue({ set });
    const { reverseReferralCommission } = await import(
      '@/lib/referrals/commission-reversals'
    );
    await reverseReferralCommission('in_refund');
    await reverseReferralCommission('in_refund');
    expect(set).toHaveBeenCalledWith({ status: 'cancelled' });
    expect(rows[0]).toEqual({
      invoice: 'in_refund',
      status: 'cancelled',
      amountCents: 999,
      paidAt: new Date('2026-09-01'),
    });
    expect(rows[1].status).toBe('approved');
  });

  it('propagates persistence failures so webhook processing cannot acknowledge lost reversal', async () => {
    mockDbUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockRejectedValue(new Error('DB unavailable')),
      }),
    });
    const { reverseReferralCommission } = await import(
      '@/lib/referrals/commission-reversals'
    );
    await expect(reverseReferralCommission('in_refund')).rejects.toThrow(
      'DB unavailable'
    );
  });
});
