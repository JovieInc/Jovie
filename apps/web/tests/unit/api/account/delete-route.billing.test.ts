/**
 * Account deletion cancels billing before unlinking the Stripe customer, and
 * survives Stripe being down (billing-lifecycle TLA-ts model).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  makeRequest,
  makeTx,
  mockCancelCustomerSubscriptionsNow,
  mockCancelSubscriptionNow,
  mockCaptureError,
  mockDbDelete,
  mockWithDbSessionTx,
  resetDeleteRouteMocks,
  selectResults,
} from './delete-route.test-utils';

describe('POST /api/account/delete billing (billing-lifecycle TLA-ts model)', () => {
  beforeEach(() => {
    resetDeleteRouteMocks();
  });

  /** Capture every users update's .set() payload, in order. */
  function captureUserUpdates() {
    const sets: Array<Record<string, unknown>> = [];
    mockWithDbSessionTx.mockImplementation(async (operation, options) => {
      const tx = makeTx();
      tx.update = vi.fn(() => ({
        set: (values: Record<string, unknown>) => {
          sets.push(values);
          return { where: vi.fn().mockResolvedValue(undefined) };
        },
      })) as unknown as typeof tx.update;
      return operation(tx, options?.clerkUserId ?? 'clerk_user_1');
    });
    return sets;
  }

  function queueBillingUser(deletedAt: Date | null = null) {
    selectResults.queue.push([
      {
        id: 'user_1',
        deletedAt,
        stripeCustomerId: 'cus_deleting',
        stripeSubscriptionId: 'sub_live',
      },
    ]);
    selectResults.queue.push([]); // founder review rows
    selectResults.queue.push([]); // agent draft ids
    selectResults.queue.push([]); // profiles
  }

  it('cancels every live subscription before unlinking the Stripe customer', async () => {
    const sets = captureUserUpdates();
    queueBillingUser();

    const { POST } = await import('@/app/api/account/delete/route');
    const response = await POST(makeRequest({ confirmation: 'DELETE' }));

    expect(response.status).toBe(200);
    expect(mockCancelCustomerSubscriptionsNow).toHaveBeenCalledWith(
      'cus_deleting',
      'account-deleted'
    );
    // The fence keeps the ids until Stripe confirmed the cancel.
    expect(sets[0]).toMatchObject({ userStatus: 'banned' });
    expect(sets[0]).not.toHaveProperty('stripeCustomerId');
    expect(sets[1]).toMatchObject({
      stripeCustomerId: null,
      stripeSubscriptionId: null,
    });
  });

  it('still deletes when Stripe is down, keeping the customer id for the sweep', async () => {
    const sets = captureUserUpdates();
    queueBillingUser();
    mockCancelCustomerSubscriptionsNow.mockRejectedValueOnce(
      new Error('stripe unavailable')
    );

    const { POST } = await import('@/app/api/account/delete/route');
    const response = await POST(makeRequest({ confirmation: 'DELETE' }));

    expect(response.status).toBe(200);
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({ userStatus: 'banned' });
    expect(sets[0]).not.toHaveProperty('stripeCustomerId');
    expect(mockCaptureError).toHaveBeenCalledWith(
      expect.stringContaining('stale-customer sweep'),
      expect.any(Error),
      expect.objectContaining({ route: '/api/account/delete' })
    );
    expect(mockDbDelete).toHaveBeenCalledTimes(7);
  });

  it('retries the cancel on a repeated delete after Stripe was down', async () => {
    const sets = captureUserUpdates();
    queueBillingUser(new Date(0));

    const { POST } = await import('@/app/api/account/delete/route');
    const response = await POST(makeRequest({ confirmation: 'DELETE' }));

    expect(response.status).toBe(200);
    expect(mockCancelCustomerSubscriptionsNow).toHaveBeenCalledOnce();
    expect(sets).toEqual([
      expect.objectContaining({
        stripeCustomerId: null,
        stripeSubscriptionId: null,
      }),
    ]);
  });

  it('cancels a stored subscription even without a customer id', async () => {
    captureUserUpdates();
    selectResults.queue.push([
      {
        id: 'user_1',
        deletedAt: null,
        stripeCustomerId: null,
        stripeSubscriptionId: 'sub_orphan',
      },
    ]);
    selectResults.queue.push([], [], []);

    const { POST } = await import('@/app/api/account/delete/route');
    await POST(makeRequest({ confirmation: 'DELETE' }));

    expect(mockCancelSubscriptionNow).toHaveBeenCalledWith(
      'sub_orphan',
      'account-deleted'
    );
    expect(mockCancelCustomerSubscriptionsNow).not.toHaveBeenCalled();
  });
});
