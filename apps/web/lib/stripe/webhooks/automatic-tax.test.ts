import type Stripe from 'stripe';
import { beforeEach, expect, it, vi } from 'vitest';
import { processStripeWebhookEvent } from './process-event';

const { capture, handle } = vi.hoisted(() => ({
  capture: vi.fn(),
  handle: vi.fn(async () => ({ success: true })),
}));
vi.mock('@/lib/observability/revenue-spine', () => ({
  captureRevenueSpineFailure: capture,
}));
vi.mock('@/lib/stripe/webhooks', () => ({ getHandler: () => ({ handle }) }));
vi.mock('@/lib/error-tracking', () => ({ captureCriticalError: vi.fn() }));
beforeEach(() => vi.clearAllMocks());
it.each(['failed', 'requires_location_inputs'])(
  'reports %s on renewal',
  async status => {
    const event = {
      type: 'invoice.finalization_failed',
      data: {
        object: { object: 'invoice', automatic_tax: { enabled: true, status } },
      },
    } as Stripe.Event;
    await processStripeWebhookEvent(event, new Date());
    expect(capture).toHaveBeenCalledWith(
      expect.objectContaining({ stage: 'webhook', severity: 'blocked' })
    );
  }
);
it.each(['apple_pay', 'google_pay'])(
  'preserves Stripe billing location when %s ZIP verification fails',
  async type => {
    const event = {
      type: 'checkout.session.completed',
      data: {
        object: {
          object: 'checkout.session',
          mode: 'subscription',
          automatic_tax: { enabled: true, status: 'complete' },
          customer_details: { address: { postal_code: '90012' } },
          payment_intent: {
            latest_charge: {
              payment_method_details: {
                card: {
                  wallet: { type },
                  checks: { address_postal_code_check: 'fail' },
                },
              },
            },
          },
        },
      },
    } as unknown as Stripe.Event;
    await processStripeWebhookEvent(event, new Date());
    expect(handle).toHaveBeenCalledWith(expect.objectContaining({ event }));
    expect(capture).not.toHaveBeenCalled();
  }
);
