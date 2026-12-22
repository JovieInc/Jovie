/**
 * The stale-customer sweep ends billing that outlived an account deletion
 * (billing-lifecycle TLA-ts model): a deletion that could not reach Stripe
 * keeps the Stripe ids, and this daily pass retries the cancel and alerts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  update: vi.fn(),
  set: vi.fn(),
  cancelCustomer: vi.fn(),
  cancelOne: vi.fn(),
  critical: vi.fn(),
  warning: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: mocks.select,
    update: mocks.update,
  },
}));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mocks.critical,
  captureWarning: mocks.warning,
}));
vi.mock('@/lib/stripe/subscription-cancel', () => ({
  cancelCustomerSubscriptionsNow: mocks.cancelCustomer,
  cancelSubscriptionNow: mocks.cancelOne,
}));

import type { ReconciliationStats } from '@/lib/billing/reconciliation/batch-processor';
import { checkStaleCustomers } from '@/lib/billing/reconciliation/stale-customers';

function stats(): ReconciliationStats {
  return {
    usersChecked: 0,
    mismatches: 0,
    fixed: 0,
    errors: 0,
    orphanedSubscriptions: 0,
    staleCustomers: 0,
  };
}

function rows(value: unknown[]) {
  mocks.select.mockReturnValue({
    from: () => ({
      where: () => ({ limit: vi.fn().mockResolvedValue(value) }),
    }),
  });
}

describe('checkStaleCustomers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.set.mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) });
    mocks.update.mockReturnValue({ set: mocks.set });
    mocks.cancelCustomer.mockResolvedValue(['sub_live']);
    mocks.cancelOne.mockResolvedValue(undefined);
  });

  it('cancels live billing of a deleted account, then unlinks it', async () => {
    rows([
      {
        id: 'user_deleted',
        stripeCustomerId: 'cus_deleted',
        stripeSubscriptionId: 'sub_live',
        deletedAt: new Date('2026-12-20'),
      },
    ]);
    const s = stats();
    await checkStaleCustomers(s);

    expect(mocks.cancelCustomer).toHaveBeenCalledWith(
      'cus_deleted',
      'account-deleted'
    );
    expect(mocks.set).toHaveBeenCalledWith(
      expect.objectContaining({
        stripeCustomerId: null,
        stripeSubscriptionId: null,
      })
    );
    expect(s).toMatchObject({ staleCustomers: 1, errors: 0 });
    expect(mocks.cancelCustomer.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.set.mock.invocationCallOrder[0]
    );
  });

  it('keeps the ids, counts an error and alerts when Stripe is still down', async () => {
    rows([
      {
        id: 'user_deleted',
        stripeCustomerId: 'cus_deleted',
        stripeSubscriptionId: null,
        deletedAt: new Date('2026-12-20'),
      },
    ]);
    mocks.cancelCustomer.mockRejectedValueOnce(new Error('stripe down'));
    const s = stats();
    await checkStaleCustomers(s);

    expect(mocks.update).not.toHaveBeenCalled();
    expect(s.errors).toBe(1);
    expect(mocks.critical).toHaveBeenCalledWith(
      expect.stringContaining('deleted account'),
      expect.any(Error),
      expect.objectContaining({ userId: 'user_deleted' })
    );
  });

  it('cancels a stored subscription of a deleted account with no customer id', async () => {
    rows([
      {
        id: 'user_deleted',
        stripeCustomerId: null,
        stripeSubscriptionId: 'sub_orphan',
        deletedAt: new Date('2026-12-20'),
      },
    ]);
    await checkStaleCustomers(stats());
    expect(mocks.cancelOne).toHaveBeenCalledWith(
      'sub_orphan',
      'account-deleted'
    );
  });

  it('only reports accounts deleted before automatic repair launched', async () => {
    rows([
      {
        id: 'user_old',
        stripeCustomerId: 'cus_old',
        stripeSubscriptionId: 'sub_old',
        deletedAt: new Date('2026-11-01'),
      },
    ]);
    const s = stats();
    await checkStaleCustomers(s);

    expect(mocks.cancelCustomer).not.toHaveBeenCalled();
    expect(mocks.cancelOne).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.warning).toHaveBeenCalledOnce();
    expect(s.staleCustomers).toBe(1);
  });
});
