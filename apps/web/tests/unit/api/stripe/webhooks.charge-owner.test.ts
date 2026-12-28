import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getPost,
  mockCaptureCriticalError,
  mockConstructEvent,
  mockDbUpdateSet,
  mockGetHandler,
  mockRetrieve,
  mockUpdateBilling,
  setSkipProcessing,
} from './webhooks.test-utils';

vi.mock('@/lib/notifications/providers/slack', () => ({
  sendSlackMessage: vi.fn().mockResolvedValue({ status: 'sent' }),
}));
vi.mock('@/lib/referrals/service', () => ({
  reverseReferralCommission: vi.fn(),
}));
vi.mock('@/lib/claim/claim-verification.server', () => ({
  markClaimPaymentsReversed: vi.fn(),
}));
vi.mock('@/lib/stripe/claim-rejection-refund', () => ({
  alertClaimRefundFailure: vi.fn(),
}));
vi.mock('@/lib/stripe/subscription-cancel', () => ({
  cancelSubscriptionNow: vi.fn(),
}));

const context = {
  chargeId: 'ch_1',
  invoiceId: 'in_1',
  customerId: 'cus_1',
  subscriptionId: 'sub_1',
  userId: 'user_removed',
};

async function deliver(type: string, livemode: boolean) {
  const { ChargeHandler } = await import(
    '@/lib/stripe/webhooks/handlers/charge-handler'
  );
  mockGetHandler.mockReturnValue(new ChargeHandler());
  const charge = {
    id: context.chargeId,
    object: 'charge',
    refunded: true,
    invoice: {
      id: context.invoiceId,
      object: 'invoice',
      subscription: context.subscriptionId,
    },
  };
  mockConstructEvent.mockReturnValue({
    id: 'evt_reversal',
    type,
    livemode,
    created: Math.floor(Date.now() / 1000),
    data: {
      object: type === 'charge.refunded' ? charge : { id: 'dp_1', charge },
    },
  });
  return (await getPost())(
    new NextRequest('http://localhost/api/stripe/webhooks', {
      method: 'POST',
      headers: { 'stripe-signature': 'sig_test' },
      body: 'test-body',
    })
  );
}

describe.each(['charge.refunded', 'charge.dispute.created'])('%s', type => {
  beforeEach(() => {
    vi.clearAllMocks();
    setSkipProcessing(false);
    mockRetrieve.mockResolvedValue({
      id: context.subscriptionId,
      status: 'active',
      customer: context.customerId,
      latest_invoice: context.invoiceId,
      metadata: { clerk_user_id: context.userId },
    });
    mockUpdateBilling.mockResolvedValue({
      success: false,
      userNotFound: true,
      error: 'User not found',
    });
  });

  it('closes a test-mode orphan once without paging', async () => {
    const response = await deliver(type, false);
    expect(response.status).toBe(200);
    expect(
      mockDbUpdateSet.mock.calls.filter(([row]) => row.processedAt)
    ).toEqual([
      [
        expect.objectContaining({
          processedAt: expect.any(Date),
          reconciliationReason: 'test_mode_orphan',
          reconciliationContext: expect.objectContaining(context),
        }),
      ],
    ]);
    expect(mockCaptureCriticalError).not.toHaveBeenCalled();
  });

  it('alerts and leaves a live orphan open for repair', async () => {
    const response = await deliver(type, true);
    expect(response.status).toBe(200);
    expect(mockDbUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        reconciliationStatus: 'needs_reconciliation',
        reconciliationReason: 'owner_not_found',
        reconciliationContext: expect.objectContaining(context),
      })
    );
    expect(mockDbUpdateSet).not.toHaveBeenCalledWith(
      expect.objectContaining({ processedAt: expect.any(Date) })
    );
    expect(mockCaptureCriticalError).toHaveBeenCalledWith(
      'Stripe event needs reconciliation',
      expect.objectContaining({ reason: 'owner_not_found' }),
      expect.anything()
    );
  });

  it('closes a live orphan only when the refund ended the subscription', async () => {
    mockRetrieve.mockResolvedValue({
      id: context.subscriptionId,
      status: 'canceled',
      customer: context.customerId,
      latest_invoice: context.invoiceId,
      metadata: { clerk_user_id: context.userId },
    });
    expect((await deliver(type, true)).status).toBe(200);
    const settled = type === 'charge.refunded';
    expect(mockDbUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining(
        settled
          ? {
              processedAt: expect.any(Date),
              reconciliationReason: 'settled_live_orphan',
            }
          : { reconciliationStatus: 'needs_reconciliation' }
      )
    );
    expect(mockCaptureCriticalError).toHaveBeenCalledTimes(settled ? 0 : 1);
  });

  it('still retries unrelated database failures', async () => {
    mockUpdateBilling.mockResolvedValueOnce({
      success: false,
      error: 'database unavailable',
    });
    expect((await deliver(type, false)).status).toBe(500);
    expect(mockUpdateBilling).toHaveBeenCalledOnce();
    expect(mockDbUpdateSet).not.toHaveBeenCalledWith(
      expect.objectContaining({ processedAt: expect.any(Date) })
    );
  });
});
