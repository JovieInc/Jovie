/**
 * Stripe Webhooks Tests - events whose owner does not exist here (JOV-14727)
 *
 * Canary, CI and staging checkouts on the shared Stripe TEST account deliver
 * subscription and invoice events naming users this database does not have.
 * They must end processed with an explicit reason (test mode) or flagged
 * needs_reconciliation (livemode), never pending behind repeated 500s.
 */

import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getPost,
  mockCaptureCriticalError,
  mockConstructEvent,
  mockDbUpdateSet,
  mockGetHandler,
  mockHandlerHandle,
  setSkipProcessing,
} from './webhooks.test-utils';

// Imported lazily: a static import would load the real DB session before
// webhooks.test-utils registers its mocks.
async function reconciliation() {
  return import('@/lib/stripe/webhooks/reconciliation');
}

async function ownerMissingRequest(livemode: boolean) {
  const { ownerNotFoundError } = await reconciliation();
  mockConstructEvent.mockReturnValue({
    id: `evt_owner_missing_${livemode}`,
    type: 'customer.subscription.deleted',
    livemode,
    created: Math.floor(Date.now() / 1000),
    data: { object: { id: 'sub_owner_missing', livemode } },
  });
  mockGetHandler.mockReturnValue({
    eventTypes: ['customer.subscription.deleted'] as const,
    handle: mockHandlerHandle,
  });
  mockHandlerHandle.mockRejectedValue(
    ownerNotFoundError('Failed to downgrade user: User not found', {
      subscriptionId: 'sub_owner_missing',
      userId: 'user_from_other_environment',
    })
  );
  return new NextRequest('http://localhost:3000/api/stripe/webhooks', {
    method: 'POST',
    headers: { 'stripe-signature': 'sig_test' },
    body: 'test-body',
  });
}

describe('/api/stripe/webhooks - owner not found', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setSkipProcessing(false);
  });

  it('closes a test-mode event as processed with an explicit reason', async () => {
    const response = await (await getPost())(await ownerMissingRequest(false));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      received: true,
      disposition: 'test_mode_orphan',
    });
    expect(mockDbUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        processedAt: expect.any(Date),
        processingStartedAt: null,
        reconciliationReason: 'test_mode_orphan',
        reconciliationContext: expect.objectContaining({
          cause: 'owner_not_found',
          livemode: false,
          stripeEventId: 'evt_owner_missing_false',
        }),
      })
    );
    // Test-mode noise holds no money and must not page.
    expect(mockCaptureCriticalError).not.toHaveBeenCalled();
  });

  it('records a live refund with no remaining exposure under the lease', async () => {
    const request = await ownerMissingRequest(true);
    const { ownerNotFoundError } = await reconciliation();
    mockConstructEvent.mockReturnValue({
      id: 'evt_settled',
      type: 'charge.refunded',
      livemode: true,
      created: Math.floor(Date.now() / 1000),
      data: { object: { id: 'ch_settled', refunded: true } },
    });
    mockHandlerHandle.mockRejectedValue(
      ownerNotFoundError('User not found', {
        userId: 'user_deleted',
        refundSettled: true,
      })
    );
    const response = await (await getPost())(request);
    expect(response.status).toBe(200);
    expect(mockDbUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        processedAt: expect.any(Date),
        reconciliationReason: 'settled_live_orphan',
        reconciliationContext: expect.objectContaining({
          livemode: true,
          cause: 'owner_not_found',
        }),
      })
    );
    expect(mockCaptureCriticalError).not.toHaveBeenCalled();
  });

  it('keeps a previously flagged live orphan on the repair list without paging twice', async () => {
    mockDbUpdateSet.mockImplementationOnce(() => ({
      where: vi.fn(() => ({
        returning: vi.fn(async () => [
          { id: 'webhook-1', reconciliationReason: 'owner_not_found' },
        ]),
      })),
    }));
    const response = await (await getPost())(await ownerMissingRequest(true));
    expect(response.status).toBe(200);
    expect(mockDbUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({ reconciliationStatus: 'needs_reconciliation' })
    );
    expect(mockCaptureCriticalError).not.toHaveBeenCalled();
  });

  it('flags a livemode event for reconciliation and alerts, without marking it processed', async () => {
    const response = await (await getPost())(await ownerMissingRequest(true));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      received: true,
      reconciliation: 'needs_reconciliation',
    });
    expect(mockDbUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        reconciliationStatus: 'needs_reconciliation',
        reconciliationReason: 'owner_not_found',
      })
    );
    expect(mockDbUpdateSet).not.toHaveBeenCalledWith(
      expect.objectContaining({ processedAt: expect.any(Date) })
    );
    expect(mockCaptureCriticalError).toHaveBeenCalledExactlyOnceWith(
      'Stripe event needs reconciliation',
      expect.objectContaining({ reason: 'owner_not_found' }),
      expect.objectContaining({ stripeEventId: 'evt_owner_missing_true' })
    );
  });

  it('treats an event without livemode as live, never as a test-mode orphan', async () => {
    const request = await ownerMissingRequest(false);
    mockConstructEvent.mockReturnValue({
      id: 'evt_owner_missing_unknown_mode',
      type: 'customer.subscription.deleted',
      created: Math.floor(Date.now() / 1000),
      data: { object: { id: 'sub_owner_missing' } },
    });

    const response = await (await getPost())(request);

    await expect(response.json()).resolves.toEqual({
      received: true,
      reconciliation: 'needs_reconciliation',
    });
    expect(mockDbUpdateSet).not.toHaveBeenCalledWith(
      expect.objectContaining({ processedAt: expect.any(Date) })
    );
  });
});
