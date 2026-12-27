import { beforeEach, expect, it, vi } from 'vitest';
import { hasFailedCard } from './card-failed';

const { audit, retrieve, list } = vi.hoisted(() => ({
  audit: vi.fn(),
  retrieve: vi.fn(),
  list: vi.fn(),
}));
vi.mock('@/lib/stripe/customer-sync/audit-log', () => ({
  getBillingAuditLog: audit,
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: { subscriptions: { retrieve }, invoicePayments: { list } },
}));
const paid = {
  isPro: true,
  plan: 'pro',
  stripeSubscriptionId: 'sub',
  stripeCustomerId: 'cus',
};
const failure = {
  eventType: 'payment_failed',
  source: 'webhook',
  previousState: paid,
  newState: { isPro: false, stripeCustomerId: 'cus' },
  metadata: { invoiceId: 'in' },
};
const success = {
  eventType: 'payment_succeeded',
  newState: paid,
  metadata: { grossAmountCents: 100 },
};
const sub = {
  customer: 'cus',
  status: 'past_due',
  latest_invoice: { id: 'in', status: 'open', amount_remaining: 100 },
};
function payment(status: string) {
  return {
    data: [
      {
        payment: {
          payment_intent: {
            status,
            last_payment_error: { payment_method: { type: 'card' } },
          },
        },
      },
    ],
  };
}
beforeEach(() => {
  audit.mockResolvedValue({ data: [failure, success] });
  retrieve.mockResolvedValue(sub);
  list.mockResolvedValue(payment('requires_payment_method'));
});
it('confirms an open failed card renewal for a previously paying owner', async () => {
  expect(await hasFailedCard('cus')).toBe(true);
  expect(await hasFailedCard('other')).toBe(false);
});
it.each(['payment_succeeded', 'subscription_deleted', 'charge_refunded'])(
  'clears after %s',
  async eventType => {
    audit.mockResolvedValue({ data: [{ eventType }, failure, success] });
    expect(await hasFailedCard('cus')).toBe(false);
  }
);
it('excludes a never-paid trial', async () => {
  audit.mockResolvedValue({ data: [failure] });
  expect(await hasFailedCard('cus')).toBe(false);
});
it.each(['succeeded', 'processing', 'requires_action'])(
  'excludes a %s retry',
  async status => {
    list.mockResolvedValue(payment(status));
    expect(await hasFailedCard('cus')).toBe(false);
  }
);
it('excludes cancellations before webhook delivery', async () => {
  retrieve.mockResolvedValue({ ...sub, status: 'canceled' });
  expect(await hasFailedCard('cus')).toBe(false);
});

it('handles a past-due subscription event arriving before the failed invoice', async () => {
  audit.mockResolvedValue({
    data: [
      { ...failure, previousState: failure.newState },
      {
        ...failure,
        eventType: 'subscription_downgraded',
        metadata: { subscriptionStatus: 'past_due' },
      },
      success,
    ],
  });
  expect(await hasFailedCard('cus')).toBe(true);
});
