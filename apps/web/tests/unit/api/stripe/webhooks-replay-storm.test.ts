import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockHasRecentDispatch = vi.fn();
const mockMarkRecentDispatch = vi.fn();
const mockBeginStripeWebhookLedger = vi.fn();
const mockProcessStripeWebhookEvent = vi.fn();

vi.mock('@/lib/webhooks/recent-dispatch', () => ({
  hasRecentDispatch: (...args: unknown[]) => mockHasRecentDispatch(...args),
  markRecentDispatch: (...args: unknown[]) => mockMarkRecentDispatch(...args),
}));

vi.mock('@/lib/stripe/webhooks/ingress', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/lib/stripe/webhooks/ingress')>();
  return {
    ...actual,
    beginStripeWebhookLedger: (...args: unknown[]) =>
      mockBeginStripeWebhookLedger(...args),
    releaseStripeWebhookLease: vi.fn(),
    readBoundedStripeWebhookBody: async (req: Request) => req.text(),
    constructVerifiedStripeEvent: () => ({
      id: 'evt_storm',
      type: 'customer.created',
      created: 1_700_000_000,
      data: { object: { id: 'cus_test' } },
    }),
    runStripeWebhookHandler: async (_route: string, fn: () => Promise<void>) =>
      fn(),
    shortCircuitStripeEventReplayIfSeen:
      actual.shortCircuitStripeEventReplayIfSeen,
    markStripeEventReplayProcessed: actual.markStripeEventReplayProcessed,
  };
});

vi.mock('@/lib/stripe/webhooks/process-event', () => ({
  processStripeWebhookEvent: (...args: unknown[]) =>
    mockProcessStripeWebhookEvent(...args),
}));

vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: async (fn: (tx: unknown) => unknown) =>
    fn({
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [{ id: 'row-1' }],
          }),
        }),
      }),
    }),
}));

vi.mock('@/lib/env-server', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/env-server')>();
  return {
    ...actual,
    env: {
      ...actual.env,
      STRIPE_WEBHOOK_SECRET: 'whsec_test',
    },
  };
});

vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    webhooks: {
      constructEvent: vi.fn(() => ({
        id: 'evt_storm',
        type: 'customer.created',
        created: 1_700_000_000,
        data: { object: { id: 'cus_test' } },
      })),
    },
  },
}));

import { POST } from '@/app/api/stripe/webhooks/route';

describe('Stripe webhook replay storm bounds', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockProcessStripeWebhookEvent.mockResolvedValue(undefined);
    mockBeginStripeWebhookLedger.mockResolvedValue({
      status: 'ready',
      webhookRecordId: 'row-1',
      leaseStartedAt: new Date('2026-01-01T00:00:00.000Z'),
      inserted: true,
    });
  });

  it('short-circuits duplicate event.id deliveries before ledger or handler work', async () => {
    mockHasRecentDispatch.mockResolvedValue(true);

    const request = new NextRequest('http://localhost/api/stripe/webhooks', {
      method: 'POST',
      body: '{}',
      headers: { 'stripe-signature': 'sig_test' },
    });

    const response = await POST(request);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      deduplicated: true,
      eventId: 'evt_storm',
    });
    expect(mockBeginStripeWebhookLedger).not.toHaveBeenCalled();
    expect(mockProcessStripeWebhookEvent).not.toHaveBeenCalled();
  });

  it('marks replay cache after durable processing completes', async () => {
    mockHasRecentDispatch.mockResolvedValue(false);

    const request = new NextRequest('http://localhost/api/stripe/webhooks', {
      method: 'POST',
      body: '{}',
      headers: { 'stripe-signature': 'sig_test' },
    });

    const response = await POST(request);
    expect(response.status).toBe(200);
    expect(mockProcessStripeWebhookEvent).toHaveBeenCalledTimes(1);
    expect(mockMarkRecentDispatch).toHaveBeenCalledWith(
      'stripe-event:/api/stripe/webhooks',
      'evt_storm',
      expect.any(Number)
    );
  });
});
