import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockHasRecentDispatch = vi.fn();
const mockMarkRecentDispatch = vi.fn();

vi.mock('@/lib/webhooks/recent-dispatch', () => ({
  hasRecentDispatch: (...args: unknown[]) => mockHasRecentDispatch(...args),
  markRecentDispatch: (...args: unknown[]) => mockMarkRecentDispatch(...args),
}));

const {
  markStripeEventReplayProcessed,
  readBoundedStripeWebhookBody,
  shortCircuitStripeEventReplayIfSeen,
} = await import('@/lib/stripe/webhooks/ingress');

describe('readBoundedStripeWebhookBody', () => {
  it('rejects bodies over the Stripe webhook byte limit', async () => {
    const oversized = 'x'.repeat(256 * 1024 + 1);
    const request = new NextRequest('http://localhost/api/stripe/webhooks', {
      method: 'POST',
      body: oversized,
    });

    await expect(readBoundedStripeWebhookBody(request)).rejects.toMatchObject({
      name: 'StripeWebhookBodyTooLargeError',
    });
  });

  it('accepts bodies within the limit', async () => {
    const request = new NextRequest('http://localhost/api/stripe/webhooks', {
      method: 'POST',
      body: '{"id":"evt_test"}',
    });

    await expect(readBoundedStripeWebhookBody(request)).resolves.toBe(
      '{"id":"evt_test"}'
    );
  });
});

describe('shortCircuitStripeEventReplayIfSeen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns a 200 deduplicated response when Redis has seen the event', async () => {
    mockHasRecentDispatch.mockResolvedValue(true);

    const response = await shortCircuitStripeEventReplayIfSeen(
      '/api/stripe/webhooks',
      'evt_replay'
    );
    expect(response?.status).toBe(200);
    expect(await response?.json()).toMatchObject({
      received: true,
      deduplicated: true,
      eventId: 'evt_replay',
    });
    expect(mockHasRecentDispatch).toHaveBeenCalledWith(
      'stripe-event:/api/stripe/webhooks',
      'evt_replay'
    );
  });

  it('returns null when the event has not been marked recently', async () => {
    mockHasRecentDispatch.mockResolvedValue(false);
    await expect(
      shortCircuitStripeEventReplayIfSeen('/api/stripe/webhooks', 'evt_new')
    ).resolves.toBeNull();
  });

  it('does not let one endpoint silence another that gets the same event', async () => {
    const seen = new Set<string>();
    mockMarkRecentDispatch.mockImplementation(
      async (scope: string, key: string) => void seen.add(`${scope}:${key}`)
    );
    mockHasRecentDispatch.mockImplementation(
      async (scope: string, key: string) => seen.has(`${scope}:${key}`)
    );

    await markStripeEventReplayProcessed('/api/stripe/webhooks', 'evt_tip');

    await expect(
      shortCircuitStripeEventReplayIfSeen(
        '/api/webhooks/stripe-tips',
        'evt_tip'
      )
    ).resolves.toBeNull();
    await expect(
      shortCircuitStripeEventReplayIfSeen('/api/stripe/webhooks', 'evt_tip')
    ).resolves.not.toBeNull();
  });
});
