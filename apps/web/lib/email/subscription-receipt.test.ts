import type Stripe from 'stripe';
import { beforeEach, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  claim: vi.fn(),
  finish: vi.fn(),
  recipient: vi.fn(),
  accepted: vi.fn(),
  send: vi.fn(),
  alert: vi.fn(),
  events: vi.fn(),
  retrieve: vi.fn(),
  payments: vi.fn(),
  release: vi.fn(),
}));
vi.mock('./release-start', () => ({ openRelease: m.release }));
vi.mock('./receipt-ledger', () => ({
  claimReceipt: m.claim,
  finishReceipt: m.finish,
  receiptRecipient: m.recipient,
  acceptedAt: m.accepted,
}));
vi.mock('./gateway', () => ({ sendStreamEmail: m.send }));
vi.mock('@/lib/error-tracking', () => ({ captureCriticalError: m.alert }));
vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    events: { list: m.events },
    invoicePayments: { list: m.payments },
    subscriptions: { retrieve: m.retrieve },
  },
}));
vi.mock('@/lib/stripe/webhooks/utils', () => ({
  extractSubscriptionIdFromInvoice: () => 'sub_demo',
}));
vi.mock('./receipt-facts', () => ({
  receiptFacts: async () => ({
    first: true,
    amount: 1000,
    currency: 'usd',
    product: 'Demo',
  }),
}));

import {
  auditSubscriptionReceipts,
  sendSubscriptionReceipt,
} from './subscription-receipt';

const now = Date.UTC(2026, 11, 27, 2);
const invoice = {
  id: 'in_demo',
  livemode: true,
  amount_paid: 1000,
  customer: 'cus_demo',
  status_transitions: { paid_at: now / 1000 - 601 },
} as Stripe.Invoice;
const sub = {
  id: 'sub_demo',
  status: 'active',
  customer: 'cus_demo',
} as Stripe.Subscription;
beforeEach(() => {
  vi.resetAllMocks();
  const keys = new Set<string>();
  m.claim.mockImplementation(async (key: string) => {
    if (keys.has(key)) return null;
    keys.add(key);
    return key;
  });
  m.release.mockResolvedValue(0);
  m.recipient.mockResolvedValue({
    id: 'user_demo',
    email: 'nora@artist.example',
    name: 'Nora Vale',
  });
  m.events.mockReturnValue([{ data: { object: invoice } }]);
  m.retrieve.mockResolvedValue(sub);
  m.payments.mockResolvedValue({
    data: [
      {
        payment: {
          charge: { id: 'ch_demo', refunded: false, disputed: false },
        },
      },
    ],
  });
  m.send.mockResolvedValue({ status: 'sent', messageId: 'demo' });
});
it('claims the invoice just once across concurrent deliveries and recovery', async () => {
  const paid = { ...invoice, attempt_count: 3 };
  await Promise.all(
    [1, 2, 3].map(() => sendSubscriptionReceipt(paid, sub, 'user_demo'))
  );
  expect(m.send).toHaveBeenCalledTimes(1);
  expect(m.send.mock.calls[0][0]).not.toHaveProperty('replyTo');
  expect(m.send).toHaveBeenCalledWith(
    expect.objectContaining({
      purpose: 'subscription-receipt',
      idempotencyKey: 'subscription-receipt:in_demo',
    })
  );
});
it('excludes trials, zero, sandbox and internal', async () => {
  await sendSubscriptionReceipt(
    { ...invoice, amount_paid: 0 },
    sub,
    'user_demo'
  );
  await sendSubscriptionReceipt(
    { ...invoice, livemode: false },
    sub,
    'user_demo'
  );
  await sendSubscriptionReceipt(
    invoice,
    { ...sub, status: 'trialing' },
    'user_demo'
  );
  m.recipient.mockResolvedValue({ email: 'demo@jov.ie' });
  await auditSubscriptionReceipts(now);
  expect(m.send).not.toHaveBeenCalled();
  expect(m.alert).not.toHaveBeenCalled();
});
it.each([
  ['purpose-held', 'held'],
  ['suppressed', 'suppressed'],
  ['error', 'provider refused'],
  ['missing', 'no address'],
  ['no-id', 'provider refused'],
  ['sent', 'late'],
] as const)('reports missing delivery once for %s', async (code, reason) => {
  if (code === 'missing') m.recipient.mockResolvedValue(null);
  if (code === 'error') m.send.mockRejectedValue(new Error('offline'));
  else if (code !== 'sent')
    m.send.mockResolvedValue(
      code === 'no-id'
        ? { status: 'sent', messageId: null }
        : { status: 'skipped', code }
    );
  await auditSubscriptionReceipts(now);
  await auditSubscriptionReceipts(now);
  expect(m.send).toHaveBeenCalledTimes(code === 'missing' ? 0 : 1);
  expect(m.alert).toHaveBeenCalledTimes(1);
  expect(m.alert).toHaveBeenCalledWith(
    expect.any(String),
    expect.any(Error),
    expect.objectContaining({ invoiceId: invoice.id, reason })
  );
});
it('never retries an acceptance, and reports only late ones', async () => {
  m.accepted
    .mockResolvedValueOnce(new Date(now - 1000))
    .mockResolvedValue(new Date(now));
  await auditSubscriptionReceipts(now);
  expect(m.alert).not.toHaveBeenCalled();
  await auditSubscriptionReceipts(now);
  expect(m.alert).toHaveBeenCalledOnce();
  expect(m.send).not.toHaveBeenCalled();
});
it('respects the grace period and lookback', async () => {
  m.events.mockReturnValue(
    [599, 172801].map(age => ({
      data: {
        object: {
          ...invoice,
          status_transitions: { paid_at: now / 1000 - age },
        },
      },
    }))
  );
  await auditSubscriptionReceipts(now);
  expect(m.claim).not.toHaveBeenCalled();
  expect(m.alert).not.toHaveBeenCalled();
});

it('leaves alone a payment made before the release and sends one made after it', async () => {
  const paid = now - 601_000;
  m.release.mockResolvedValue(paid + 1);
  await auditSubscriptionReceipts(now);
  expect(m.send).not.toHaveBeenCalled();
  expect(m.alert).not.toHaveBeenCalled();
  m.release.mockResolvedValue(paid);
  await auditSubscriptionReceipts(now);
  expect(m.send).toHaveBeenCalledTimes(1);
});
it.each([Date.UTC(2026, 11, 26, 23), Date.UTC(2026, 11, 27, 0, 59, 59), 0])(
  'never backfills a pre-launch payment at %s',
  async time => {
    const past = {
      ...invoice,
      status_transitions: {
        ...invoice.status_transitions,
        paid_at: time / 1000,
      },
    };
    m.events.mockReturnValue([{ data: { object: past } }]);
    await sendSubscriptionReceipt(past, sub, 'user_demo');
    await auditSubscriptionReceipts(now);
    expect(m.payments).not.toHaveBeenCalled();
    expect(m.send).not.toHaveBeenCalled();
    expect(m.alert).not.toHaveBeenCalled();
  }
);
it.each([
  { refunded: true },
  { amount_refunded: 1 },
  { disputed: true },
  { receipt_email: 'demo@example.test' },
])('blocks unsafe charge %j on both paths', async charge => {
  m.payments.mockResolvedValue({
    data: [
      {
        payment: {
          payment_intent: { latest_charge: { ...charge, id: 'ch_demo' } },
        },
      },
    ],
  });
  await sendSubscriptionReceipt(invoice, sub, 'user_demo');
  await auditSubscriptionReceipts(now);
  await auditSubscriptionReceipts(now);
  expect(m.send).not.toHaveBeenCalled();
  expect(m.alert).toHaveBeenCalledTimes('receipt_email' in charge ? 1 : 0);
});
it('still confirms a Link sale, whose own receipt is expected', async () => {
  m.payments.mockResolvedValue({
    data: [
      {
        payment: {
          payment_intent: {
            latest_charge: {
              id: 'ch_demo',
              receipt_email: 'demo@example.test',
            },
          },
        },
      },
    ],
  });
  const linkSale = { ...sub, managed_payments: { enabled: true } };
  m.retrieve.mockResolvedValue(linkSale);
  await sendSubscriptionReceipt(invoice, linkSale, 'user_demo');
  expect(m.send).toHaveBeenCalledTimes(1);
  m.accepted.mockResolvedValue(new Date(now - 600_000));
  await auditSubscriptionReceipts(now);
  expect(m.alert).not.toHaveBeenCalled();
});
it('fails closed when current charge status cannot be checked', async () => {
  m.payments.mockRejectedValue(new Error('unavailable'));
  await expect(
    sendSubscriptionReceipt(invoice, sub, 'user_demo')
  ).rejects.toThrow('unavailable');
  expect(m.send).not.toHaveBeenCalled();
});
