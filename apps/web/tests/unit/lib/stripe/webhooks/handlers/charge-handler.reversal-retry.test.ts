/**
 * A charge reversal always ends the subscription, even when the billing
 * update is skipped: a newer event already won the row (stale_event), or the
 * revoke committed and only the Stripe cancel failed (duplicate_event on
 * redelivery). Billing-lifecycle TLA-ts model.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import {
  mockExpireReferralOnChurn,
  mockInvalidateBillingCache,
  mockStripeSubscriptionsCancel,
  mockUpdateUserBillingStatus,
  refundContext,
  refundedCharge,
  resetChargeHandlerMocks,
} from './charge-handler.test-utils';

// Import after the harness above registers its mocks.
const { ChargeHandler } = await import(
  '@/lib/stripe/webhooks/handlers/charge-handler'
);

describe('@critical ChargeHandler reversal cancel', () => {
  let handler: InstanceType<typeof ChargeHandler>;

  beforeEach(() => {
    resetChargeHandlerMocks();
    handler = new ChargeHandler();
  });

  it('still cancels the reversed subscription when the billing update is a stale-event skip', async () => {
    // A newer billing event already won the row, but the reversal is a
    // fact: the subscription ends, and its subscription.deleted (newer
    // than both) revokes access (billing-lifecycle TLA-ts model).
    mockUpdateUserBillingStatus.mockResolvedValue({
      success: true,
      skipped: true,
      skipReason: 'stale_event',
      reason: 'Event is older than last processed event',
      appUserId: 'app_user_123',
    });

    const result = await handler.handle(refundContext(refundedCharge()));

    expect(result).toEqual({
      success: true,
      skipped: true,
      reason: 'Event is older than last processed event',
    });
    expect(mockStripeSubscriptionsCancel).toHaveBeenCalledWith(
      'sub_123',
      {},
      { idempotencyKey: 'subscription-cancel:charge-reversal:sub_123' }
    );
    expect(mockExpireReferralOnChurn).not.toHaveBeenCalled();
  });

  it('cancels on Stripe redelivery after the first cancel failed (duplicate_event)', async () => {
    const context = refundContext(refundedCharge(), 'evt_refund_retry');
    mockStripeSubscriptionsCancel.mockRejectedValueOnce(
      new Error('stripe timeout')
    );
    await expect(handler.handle(context)).rejects.toThrow('stripe timeout');

    // The revoke committed with this event id, so the retry is a duplicate.
    mockUpdateUserBillingStatus.mockResolvedValueOnce({
      success: true,
      skipped: true,
      skipReason: 'duplicate_event',
      reason: 'Stripe event already applied',
      appUserId: 'app_user_123',
    });
    const retry = await handler.handle(context);

    expect(retry).toEqual({ success: true });
    expect(mockStripeSubscriptionsCancel).toHaveBeenCalledTimes(2);
    expect(mockStripeSubscriptionsCancel).toHaveBeenLastCalledWith(
      'sub_123',
      {},
      { idempotencyKey: 'subscription-cancel:charge-reversal:sub_123' }
    );
    expect(mockExpireReferralOnChurn).toHaveBeenCalledWith('app_user_123');
    expect(mockInvalidateBillingCache).toHaveBeenCalledWith('app_user_123');
  });
});
