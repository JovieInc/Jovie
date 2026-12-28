import { beforeEach, expect, it, vi } from 'vitest';
import { canDeliverToFan } from '../email/gateway/fan-consent';
import registry from '../email/stream-registry.json';
import { accountFor, closedAccountIsInternal } from './data';

const h = vi.hoisted(() => ({
  rows: [] as unknown[],
  customer: vi.fn(),
  charge: vi.fn(),
}));
vi.mock('../db', () => ({
  db: {
    select: () => ({
      from: () => ({ where: () => ({ limit: async () => h.rows }) }),
    }),
  },
}));
vi.mock('../stripe/client', () => ({
  stripe: {
    customers: { retrieve: h.customer },
    charges: { retrieve: h.charge },
  },
}));
beforeEach(() => {
  h.rows = [];
  h.customer.mockReset();
  h.charge.mockReset();
});

it.each([
  ['qa+dogfood@fixture.dev', true],
  ['nora@fixture.dev', false],
  [null, false],
])(
  'reads an unlinked Stripe customer from its email: %s',
  async (email, internal) => {
    h.customer.mockResolvedValue({ email });
    h.charge.mockResolvedValue({ livemode: true, customer: { id: 'cus_1' } });
    expect(await accountFor({ customer: 'cus_1' })).toBeNull();
    expect(await closedAccountIsInternal({ customer: 'cus_1' })).toBe(internal);
    expect(await closedAccountIsInternal({ charge: 'ch_1' })).toBe(internal);
    expect(h.customer).toHaveBeenCalledWith('cus_1');
  }
);
it('counts a customer Stripe also deleted as a real one', async () => {
  h.customer.mockResolvedValue({ deleted: true });
  expect(await closedAccountIsInternal({ customer: 'cus_1' })).toBe(false);
});
it('keeps the class of a closed row after its email is erased', async () => {
  expect(await closedAccountIsInternal({ id: '1' })).toBe(false);
  h.rows = [{ email: null, accountClass: 'canary' }];
  expect(await closedAccountIsInternal({ id: '1' })).toBe(true);
});
it('is an open purpose on the stream that can never be paused', async () => {
  expect(registry.purposes['founder-alert']).toBe('active');
  expect(registry.streams.transactional.pausable).toBe(false);
  await expect(
    canDeliverToFan(
      {
        stream: 'transactional',
        purpose: 'founder-alert',
        consent: { basis: 'account-transaction' },
        to: 'operator@fixture.dev',
        subject: 's',
        text: 't',
      },
      undefined
    )
  ).resolves.toBe(true);
});
