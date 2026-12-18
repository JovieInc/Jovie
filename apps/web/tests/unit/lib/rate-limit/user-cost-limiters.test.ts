import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockLimit } = vi.hoisted(() => ({ mockLimit: vi.fn() }));

vi.mock('@/lib/rate-limit/rate-limiter', () => {
  class FakeRateLimiter {
    constructor(readonly config: unknown) {}
    limit = mockLimit;
  }
  return {
    RateLimiter: FakeRateLimiter,
    createRateLimiter: (config: unknown) => new FakeRateLimiter(config),
  };
});

import { adminCostRateLimit } from '@/lib/rate-limit/user-cost-limiters';

const reset = new Date(Date.now() + 60_000);

describe('adminCostRateLimit (JOV-17313)', () => {
  beforeEach(() => mockLimit.mockReset());

  it('lets an admin through and keys on their user id', async () => {
    mockLimit.mockResolvedValue({
      success: true,
      limit: 60,
      remaining: 59,
      reset,
    });
    const result = await adminCostRateLimit({ auth: { userId: 'user_admin' } });
    expect(result).toBeNull();
    expect(mockLimit).toHaveBeenCalledWith('user_admin');
  });

  it('returns a no-store 429 once the hourly budget is spent', async () => {
    mockLimit.mockResolvedValue({
      success: false,
      limit: 60,
      remaining: 0,
      reset,
    });
    const result = await adminCostRateLimit({
      auth: { userId: 'user_admin' },
      responseHeaders: { 'X-Route': 'leads' },
    });
    expect(result?.status).toBe(429);
    expect(result?.headers.get('Cache-Control')).toBe('no-store');
    expect(result?.headers.get('X-Route')).toBe('leads');
  });

  it('never consumes budget without a user id', async () => {
    expect(await adminCostRateLimit({ auth: { userId: null } })).toBeNull();
    expect(mockLimit).not.toHaveBeenCalled();
  });
});
