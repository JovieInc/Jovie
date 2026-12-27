// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { captureError } from '@/lib/error-tracking';
import { createMerchCheckoutSession } from '@/lib/merch/orders';
import { POST } from './route';

vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/flags/server', () => ({ getAppFlagValue: async () => true }));
vi.mock('@/lib/merch/orders', () => ({ createMerchCheckoutSession: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({
  getClientIP: () => '127.0.0.1',
  merchCheckoutLimiter: { limit: async () => ({ success: true }) },
}));

it.each([
  ['not sellable', 409],
  ['connect-not-ready', 409],
  ['secret query artist@example.com', 500],
] as const)(
  'preserves checkout response and reports only unexpected errors (%s)',
  async (message, status) => {
    vi.clearAllMocks();
    vi.mocked(createMerchCheckoutSession).mockRejectedValueOnce(
      new Error(message)
    );
    const response = await POST(
      new Request('https://example.test/api/merch/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          merchCardId: 'b6bea45a-a631-4758-b9d7-fd75cfb71d2b',
          variantKey: 'test',
          handle: 'artist',
        }),
      })
    );
    expect(response.status).toBe(status);
    if (status === 409) expect(captureError).not.toHaveBeenCalled();
    else
      expect(captureError).toHaveBeenCalledWith(
        '[merch] Checkout session creation failed',
        undefined,
        { route: '/api/merch/checkout' }
      );
  }
);
