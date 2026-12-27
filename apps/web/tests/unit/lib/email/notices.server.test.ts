import { PgDialect } from 'drizzle-orm/pg-core';
import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  claimPageNotice,
  deliverNotice,
  refundNotice,
  rejectedNotice,
  routePaymentFailure,
} from '@/lib/email/notices.server';

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  list: vi.fn(),
  retrieve: vi.fn(),
  limit: vi.fn(),
  suppressed: vi.fn(),
  keys: new Map<string, unknown>(),
  critical: vi.fn(),
  enabled: vi.fn(),
  payment: vi.fn(),
}));
vi.mock('@/lib/email/notice-policy', () => ({
  noticeEnabled: mocks.enabled,
  NOTICE_START: Date.parse('2026-12-27T03:00:00Z'),
}));
vi.mock('@/lib/email/gateway', () => ({ sendStreamEmail: mocks.send }));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mocks.critical,
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: { refunds: { list: mocks.list, retrieve: mocks.retrieve } },
}));
vi.mock('@/lib/notifications/suppression', () => ({
  isEmailSuppressed: mocks.suppressed,
}));
vi.mock('@/lib/accounts/internal-account', () => ({
  isInternalAccount: (user: { accountClass?: string }) => !!user.accountClass,
}));
vi.mock('@/lib/db', () => ({
  db: {
    delete: () => ({
      where: (filter: import('drizzle-orm').SQL) => {
        for (const key of new PgDialect().sqlToQuery(filter).params)
          mocks.keys.delete(String(key));
      },
    }),
    select: () => ({
      from: () => ({
        innerJoin: () => ({ where: () => ({ limit: mocks.payment }) }),
        where: () => ({
          limit: mocks.limit,
          orderBy: () => ({ limit: mocks.limit }),
        }),
      }),
    }),
  },
}));
vi.mock('@/lib/db/ovie-operating-rows', () => ({
  operatingRows: {
    setIfAbsent: async (key: string, value: unknown) => {
      if (mocks.keys.has(key)) return false;
      mocks.keys.set(key, value);
      return true;
    },
    get: async (key: string) => mocks.keys.get(key),
  },
}));

const recipient = { userId: 'demo' };
const at = new Date('2030-03-16');
const person = { signup: at, id: 'demo', email: 'artist@example.test' };
const rejection = () =>
  deliverNotice(
    recipient,
    'claim',
    at,
    { purpose: 'turned-down', artist: 'Demo', refunded: '$12.34' },
    'refund-id'
  );
const refund = () =>
  deliverNotice(
    recipient,
    'charge',
    at,
    {
      purpose: 'subscription_refund',
      date: at,
      amount: '$12.34',
      ended: false,
    },
    'refund-id'
  );

describe('transactional notice claims', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.keys.clear();
    mocks.enabled.mockReturnValue(true);
    mocks.limit.mockResolvedValue([person]);
    mocks.suppressed.mockResolvedValue({ suppressed: false });
    mocks.send.mockResolvedValue({ status: 'sent' });
  });
  it.each(['skipped', 'rejected'])(
    'releases both claims on a confirmed %s and alerts without an address',
    async status => {
      mocks.send.mockResolvedValueOnce({ status, detail: person.email });
      await rejection();
      expect(mocks.keys.size).toBe(0);
      expect(mocks.critical).toHaveBeenCalledExactlyOnceWith(
        expect.any(String),
        expect.any(Error),
        { purpose: 'turned-down', eventId: 'claim', outcome: status }
      );
      expect(JSON.stringify(mocks.critical.mock.calls)).not.toContain(
        person.email
      );
      await rejection();
      expect(mocks.send).toHaveBeenCalledTimes(2);
      expect(mocks.send.mock.calls[1][0].text).toContain('sent your');
    }
  );
  it.each(['error', 'exception'])(
    'retains both claims and alerts once on an uncertain %s',
    async outcome => {
      if (outcome === 'error')
        mocks.send.mockResolvedValueOnce({
          status: 'error',
          error: person.email,
        });
      else mocks.send.mockRejectedValueOnce(new Error(person.email));
      await rejection();
      await rejection();
      expect(mocks.keys.size).toBe(2);
      expect(mocks.send).toHaveBeenCalledTimes(1);
      expect(mocks.critical).toHaveBeenCalledExactlyOnceWith(
        expect.any(String),
        expect.any(Error),
        expect.objectContaining({ purpose: 'turned-down', eventId: 'claim' })
      );
      expect(JSON.stringify(mocks.critical.mock.calls)).not.toContain(
        person.email
      );
      expect(mocks.critical.mock.calls[0][1].message).not.toContain(
        person.email
      );
    }
  );
  const invoice = {
    id: 'invoice',
    livemode: true,
    attempt_count: 1,
    billing_reason: 'subscription_cycle',
    amount_due: 1234,
    currency: 'usd',
  } as Stripe.Invoice;
  it('keeps pre-launch customers on legacy dunning, including later attempts', async () => {
    const legacy = vi.fn();
    mocks.limit.mockResolvedValue([{ ...person, signup: new Date(0) }]);
    mocks.payment
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'payment' }]);
    await routePaymentFailure(person.id, invoice, at, legacy);
    await routePaymentFailure(
      person.id,
      { ...invoice, attempt_count: 2 },
      at,
      legacy
    );
    expect(legacy).toHaveBeenCalledTimes(2);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it('sends only the first eligible renewal and never switches to legacy on hold or replay', async () => {
    const legacy = vi.fn();
    await routePaymentFailure(person.id, invoice, at, legacy);
    await routePaymentFailure(person.id, invoice, at, legacy);
    await routePaymentFailure(
      person.id,
      { ...invoice, attempt_count: 2 },
      at,
      legacy
    );
    mocks.enabled.mockReturnValue(false);
    await routePaymentFailure(
      person.id,
      { ...invoice, attempt_count: 3 },
      at,
      legacy
    );
    expect(mocks.send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ purpose: 'failed', to: person.email })
    );
    expect(legacy).not.toHaveBeenCalled();
  });
  it('does not send test invoices or new-account repeat and initial attempts', async () => {
    const legacy = vi.fn();
    for (const patch of [
      { livemode: false },
      { attempt_count: 2 },
      { billing_reason: 'subscription_create' as const },
    ])
      await routePaymentFailure(
        person.id,
        { ...invoice, ...patch },
        at,
        legacy
      );
    expect(mocks.send).not.toHaveBeenCalled();
    expect(legacy).not.toHaveBeenCalled();
  });
  it('stops held events before looking up the recipient', async () => {
    mocks.enabled.mockReturnValue(false);
    await rejection();
    expect(mocks.limit).not.toHaveBeenCalled();
  });
  it('excludes internal, missing and suppressed recipients before claiming', async () => {
    for (const patch of [
      { accountClass: 'synthetic' },
      { email: null },
      { suppressed: at },
      { deleted: at },
    ]) {
      mocks.limit.mockResolvedValueOnce([{ ...person, ...patch }]);
      await rejection();
    }
    mocks.suppressed.mockResolvedValue({ suppressed: true });
    await rejection();
    expect(mocks.keys.size).toBe(0);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it('requires a signup or live payment since launch and uses the account address', async () => {
    mocks.limit.mockResolvedValue([{ ...person, signup: new Date(0) }]);
    mocks.payment
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'payment' }]);
    await rejection();
    expect(mocks.keys.size).toBe(0);
    await rejection();
    expect(mocks.send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ to: person.email })
    );
  });
  it('claims one copy across concurrent deliveries and skips a later refund', async () => {
    await Promise.all([rejection(), rejection()]);
    await refund();
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        stream: 'transactional',
        purpose: 'turned-down',
        text: expect.stringContaining(
          'sent your $12.34 back. Banks usually take 5 to 10 business days to show it.'
        ),
      })
    );
  });

  it('lets a paid rejection explain the refund even if Stripe arrives first', async () => {
    const charge = {
      id: 'ch',
      livemode: true,
      customer: 'customer',
      amount: 1234,
      amount_refunded: 1234,
      refunded: true,
      currency: 'usd',
    } as Stripe.Charge;
    const reversal = {
      charge,
      id: 'refund-id',
      amount: 1234,
      currency: 'usd',
      status: 'succeeded',
      created: at.getTime() / 1000,
      metadata: { source: 'claim_verification_rejected' },
    };
    mocks.list.mockResolvedValue({ data: [reversal] });
    mocks.retrieve.mockResolvedValue(reversal);
    await refundNotice(charge, {} as Stripe.Invoice, true, at);
    await rejectedNotice(person.id, 'claim', at, 'Demo', 'refund-id');
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send.mock.calls[0][0].text).toContain(
      'sent your $12.34 back.'
    );
  });
  it('omits the money line for pending refunds', async () => {
    mocks.retrieve.mockResolvedValue({
      status: 'pending',
      charge: { livemode: true },
      amount: 1234,
    });
    await rejectedNotice(person.id, 'claim', at, 'Demo', 'refund-id');
    expect(mocks.send.mock.calls[0][0].text).not.toContain('sent your');
  });
  it('sends the no-check version once per profile and only after publication', async () => {
    const page = {
      handle: 'demo',
      userId: person.id,
      claimed: true,
      public: true,
      settings: {},
    };
    const publish = (when: Date) =>
      claimPageNotice('profile', person.id, when, {
        purpose: 'public-unchecked',
      });
    mocks.limit.mockResolvedValueOnce([{ ...page, public: false }]);
    await publish(at);
    expect(mocks.send).not.toHaveBeenCalled();
    for (const when of [at, new Date(+at + 1000)]) {
      mocks.limit
        .mockResolvedValueOnce([page])
        .mockResolvedValueOnce([{ cover: 'https://example.test/cover.jpg' }]);
      await publish(when);
    }
    expect(mocks.send).toHaveBeenCalledTimes(1);
    const message = mocks.send.mock.calls[0][0];
    expect(message.html).toContain('https://example.test/cover.jpg');
    expect(message.text).toContain('Instagram bio');
    expect(message.text).not.toContain('confirmed');
  });
});
