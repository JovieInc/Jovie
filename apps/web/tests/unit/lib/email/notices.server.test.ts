import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  claimPageNotice,
  deliverNotice,
  refundNotice,
  rejectedNotice,
} from '@/lib/email/notices.server';

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  list: vi.fn(),
  retrieve: vi.fn(),
  limit: vi.fn(),
  suppressed: vi.fn(),
  keys: new Set<string>(),
  enabled: vi.fn(),
  payment: vi.fn(),
}));
vi.mock('@/lib/email/notice-policy', () => ({
  noticeEnabled: mocks.enabled,
  NOTICE_START: Date.parse('2026-12-27T03:00:00Z'),
}));
vi.mock('@/lib/email/send', () => ({ sendEmail: mocks.send }));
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
vi.mock('@/lib/ovie/mcp/postgres-backend', () => ({
  postgresRecordBackend: () => ({
    setIfAbsent: async (key: string) => {
      if (mocks.keys.has(key)) return false;
      mocks.keys.add(key);
      return true;
    },
  }),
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
    mocks.send.mockResolvedValue({ success: true });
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
