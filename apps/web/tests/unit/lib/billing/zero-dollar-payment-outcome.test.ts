import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Outcome: a $0 payment never counts as a successful payment (JOV-18233).
 * Each consumer that treats an invoice as "paid" is driven twice, once with a
 * real charge and once with $0, and the $0 run must leave no trace: no trial
 * conversion written, no referral commission, no "previously paying owner".
 */

const m = vi.hoisted(() => ({
  audit: vi.fn(),
  retrieve: vi.fn(),
  list: vi.fn(),
  recordCommission: vi.fn(),
  txWrites: [] as unknown[],
}));

vi.mock('@/lib/stripe/customer-sync/audit-log', () => ({
  getBillingAuditLog: m.audit,
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    subscriptions: { retrieve: m.retrieve },
    invoicePayments: { list: m.list },
  },
}));
vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: async (fn: (tx: unknown) => unknown) => {
    const tx = {
      update: () => ({
        set: (values: unknown) => ({
          where: () => {
            m.txWrites.push(values);
            return Promise.resolve();
          },
        }),
      }),
    };
    return fn(tx);
  },
}));
vi.mock('@/lib/referrals/service', () => ({
  activateReferral: vi.fn(),
  recordCommission: m.recordCommission,
}));
vi.mock('@/lib/waitlist/paid-admission', () => ({ admitPaidUser: vi.fn() }));
vi.mock('@/lib/leads/funnel-events', () => ({
  attributeLeadPaidConversionByAppUserId: vi.fn(),
}));
vi.mock('@/lib/acquisition/artist-offer-funnel.server', () => ({
  recordArtistOfferStage: vi.fn(),
}));
vi.mock('@/lib/claim/claim-verification.server', () => ({
  markClaimVerificationsPaid: vi.fn(),
}));

import { hasFailedCard } from '@/lib/billing/card-failed';
import { recordTrialConversion } from '@/lib/billing/subscription-conversion.server';
import { recordInvoicePaymentEffects } from '@/lib/stripe/webhooks/post-activation';

const eventTime = new Date('2027-01-02T12:00:00Z');
function invoice(amountPaid: number): Stripe.Invoice {
  return {
    id: `in_${amountPaid}`,
    livemode: true,
    amount_paid: amountPaid,
    currency: 'usd',
    period_start: 1_767_000_000,
    period_end: 1_769_600_000,
    status_transitions: { paid_at: 1_767_300_000 },
  } as unknown as Stripe.Invoice;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.txWrites.length = 0;
  m.recordCommission.mockResolvedValue(undefined);
});

describe('a $0 payment never counts as a successful payment', () => {
  it('records no trial conversion for a $0 invoice, and one for a paid invoice', async () => {
    await recordTrialConversion('user-1', invoice(0), eventTime);
    expect(m.txWrites).toHaveLength(0);

    await recordTrialConversion('user-1', invoice(2000), eventTime);
    expect(m.txWrites).toEqual([
      { trialConvertedAt: new Date(1_767_300_000 * 1000) },
    ]);
  });

  it('pays no referral commission and converts no trial on a $0 invoice webhook', async () => {
    await recordInvoicePaymentEffects('user-1', invoice(0), eventTime);
    expect(m.recordCommission).not.toHaveBeenCalled();
    expect(m.txWrites).toHaveLength(0);

    await recordInvoicePaymentEffects('user-1', invoice(2000), eventTime);
    expect(m.recordCommission).toHaveBeenCalledTimes(1);
    expect(m.recordCommission.mock.calls[0][0]).toMatchObject({
      referredUserId: 'user-1',
      stripeInvoiceId: 'in_2000',
      paymentAmountCents: 2000,
    });
    expect(m.txWrites).toHaveLength(1);
  });

  it('does not treat an owner whose only "payment" was $0 as a failed paying card', async () => {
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
      metadata: { invoiceId: 'in_open' },
    };
    const succeeded = (grossAmountCents: number) => ({
      eventType: 'payment_succeeded',
      newState: paid,
      metadata: { grossAmountCents },
    });
    m.retrieve.mockResolvedValue({
      customer: 'cus',
      status: 'past_due',
      latest_invoice: { id: 'in_open', status: 'open', amount_remaining: 2000 },
    });
    m.list.mockResolvedValue({
      data: [
        {
          payment: {
            payment_intent: {
              status: 'requires_payment_method',
              last_payment_error: { payment_method: { type: 'card' } },
            },
          },
        },
      ],
    });

    m.audit.mockResolvedValue({ data: [failure, succeeded(0)] });
    expect(await hasFailedCard('cus')).toBe(false);

    m.audit.mockResolvedValue({ data: [failure, succeeded(2000)] });
    expect(await hasFailedCard('cus')).toBe(true);
  });
});
