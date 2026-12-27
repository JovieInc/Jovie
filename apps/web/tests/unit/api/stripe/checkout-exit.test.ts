import { beforeEach, expect, it, vi } from 'vitest';
import { checkoutExit } from '@/app/billing/cancel/status';

const { list, auth } = vi.hoisted(() => ({ list: vi.fn(), auth: vi.fn() }));
vi.mock('@/lib/auth/cached', () => ({ getCachedAuth: auth }));
vi.mock('@/lib/stripe/customer-sync', () => ({
  getUserBillingInfoByClerkId: async () => ({
    success: true,
    data: { stripeCustomerId: 'cus_test' },
  }),
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: { checkout: { sessions: { list } } },
}));
const attempt = 'a'.repeat(32);
const session = {
  customer: 'cus_test',
  metadata: { clerk_user_id: 'user_test' },
  cancel_url: 'https://jov.ie/billing/cancel?attempt=' + attempt,
  status: 'expired',
  payment_status: 'unpaid',
};
beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({ userId: 'user_test' });
});
it.each([
  ['expired', 'unpaid', 'expired'],
  ['complete', 'paid', 'paid'],
  ['complete', 'unpaid', 'unknown'],
  ['open', 'unpaid', 'unknown'],
  ['complete', 'no_payment_required', 'unknown'],
])('checks %s / %s with Stripe', async (status, payment_status, result) => {
  list.mockResolvedValue({
    data: [
      {
        ...session,
        cancel_url: 'https://jov.ie/billing/cancel?attempt=other',
        payment_status: 'paid',
      },
      { ...session, status, payment_status },
    ],
  });
  expect(await checkoutExit(attempt)).toBe(result);
  expect(list).toHaveBeenCalledWith(
    expect.objectContaining({ customer: 'cus_test' })
  );
});
it('cannot confirm a missing, foreign or unavailable checkout', async () => {
  expect(await checkoutExit(undefined)).toBe('unknown');
  auth.mockResolvedValueOnce({ userId: null });
  expect(await checkoutExit(attempt)).toBe('unknown');
  expect(list).not.toHaveBeenCalled();
  list.mockResolvedValueOnce({
    data: [{ ...session, metadata: { clerk_user_id: 'other' } }],
  });
  expect(await checkoutExit(attempt)).toBe('unknown');
  list.mockRejectedValueOnce(new Error('unavailable'));
  expect(await checkoutExit(attempt)).toBe('unknown');
});
