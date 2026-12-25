import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getAuth: vi.fn(),
  getCookie: vi.fn(),
  retrieve: vi.fn(),
}));

vi.mock('@/lib/auth/cached', () => ({ getCachedAuth: mocks.getAuth }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: mocks.getCookie }),
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: { checkout: { sessions: { retrieve: mocks.retrieve } } },
}));

import {
  checkoutCancelAttempt,
  checkoutCancelCookie,
  readCheckoutCancelStatus,
} from './checkout-cancel-status.server';

const attempt = checkoutCancelAttempt('checkout:fixture-1');
const checkout = {
  mode: 'subscription',
  metadata: { clerk_user_id: 'user_fixture' },
  cancel_url: `https://jov.ie/billing/cancel?attempt=${attempt}`,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getAuth.mockResolvedValue({ userId: 'user_fixture' });
  mocks.getCookie.mockReturnValue({ value: 'cs_test_fixture' });
});

describe('leaving Stripe checkout', () => {
  it.each([
    ['expired', 'unpaid', 'unpaid'],
    ['complete', 'paid', 'paid'],
    ['open', 'unpaid', 'unknown'],
    ['complete', 'unpaid', 'unknown'],
    ['complete', 'no_payment_required', 'unknown'],
    ['expired', 'paid', 'unknown'],
  ])(
    'only reports confirmed money movement (%s, %s)',
    async (status, payment_status, expected) => {
      mocks.retrieve.mockResolvedValue({ ...checkout, status, payment_status });
      await expect(readCheckoutCancelStatus(attempt)).resolves.toBe(expected);
      expect(mocks.getCookie).toHaveBeenCalledWith(
        checkoutCancelCookie(attempt)
      );
      expect(mocks.retrieve).toHaveBeenCalledWith('cs_test_fixture');
    }
  );

  it('cannot confirm a payment for another customer or checkout attempt', async () => {
    const paid = { ...checkout, status: 'complete', payment_status: 'paid' };
    mocks.retrieve
      .mockResolvedValueOnce({
        ...paid,
        metadata: { clerk_user_id: 'other_fixture' },
      })
      .mockResolvedValueOnce({
        ...paid,
        cancel_url: 'https://jov.ie/billing/cancel?attempt=other',
      });
    await expect(readCheckoutCancelStatus(attempt)).resolves.toBe('unknown');
    await expect(readCheckoutCancelStatus(attempt)).resolves.toBe('unknown');
  });

  it('holds old links and missing cookies at unknown without asking Stripe', async () => {
    mocks.getCookie.mockReturnValue(undefined);
    await expect(readCheckoutCancelStatus(undefined)).resolves.toBe('unknown');
    await expect(readCheckoutCancelStatus(attempt)).resolves.toBe('unknown');
    expect(mocks.retrieve).not.toHaveBeenCalled();
  });

  it('holds transient Stripe failures at unknown', async () => {
    mocks.retrieve.mockRejectedValue(new Error('fixture timeout'));
    await expect(readCheckoutCancelStatus(attempt)).resolves.toBe('unknown');
  });
});
