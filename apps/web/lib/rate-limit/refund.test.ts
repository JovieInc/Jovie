import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RateLimitConfig } from '@/lib/rate-limit/types';

const redisLimit = vi.hoisted(() => vi.fn());
const store = vi.hoisted(() => ({ kind: 'upstash' }));
vi.mock('@/lib/rate-limit/redis-limiter', () => ({
  createRedisRateLimiter: () => ({ limit: redisLimit }),
  isRedisAvailable: () => true,
}));
vi.mock('@/lib/redis-store', async importOriginal => ({
  ...(await importOriginal<object>()),
  selectRedisStore: () => ({ kind: store.kind }),
}));

const { RateLimiter } = await import('@/lib/rate-limit/rate-limiter');

const config: RateLimitConfig = {
  name: 'weekly',
  limit: 2,
  window: '7 d',
  prefix: 'refund-test',
  trafficClass: 'authenticated',
  analytics: false,
  algorithm: 'sliding-window',
};

describe('RateLimiter.refund', () => {
  beforeEach(() => {
    redisLimit.mockReset().mockImplementation(async () => ({
      success: true,
      limit: 2,
      remaining: 1,
      reset: Date.now() + 60_000,
    }));
    store.kind = 'upstash';
  });
  afterEach(() => vi.useRealTimers());

  it('gives one unit back to Redis', async () => {
    const limiter = new RateLimiter(config);
    const charge = await limiter.limit('u1');
    expect(await limiter.refund('u1', charge)).toBe(true);
    expect(redisLimit).toHaveBeenLastCalledWith('u1', { rate: -1 });
    expect(redisLimit).toHaveBeenCalledTimes(2);
  });

  it('gives nothing back for a denied charge or an ended window', async () => {
    vi.useFakeTimers();
    const limiter = new RateLimiter(config);
    const charge = await limiter.limit('u1');
    expect(await limiter.refund('u1', { ...charge, success: false })).toBe(
      false
    );
    vi.advanceTimersByTime(60_000);
    expect(await limiter.refund('u1', charge)).toBe(false);
    expect(redisLimit).toHaveBeenCalledTimes(1);
  });

  it('never exceeds the limit in the memory store', async () => {
    store.kind = 'memory';
    const limiter = new RateLimiter(config);
    const first = await limiter.limit('u2');
    await limiter.limit('u2');
    expect((await limiter.limit('u2')).success).toBe(false);
    expect(await limiter.refund('u2', first)).toBe(true);
    expect((await limiter.limit('u2')).success).toBe(true);
    expect((await limiter.limit('u2')).success).toBe(false);
  });

  it('does not retry when Redis fails', async () => {
    const limiter = new RateLimiter(config);
    const charge = await limiter.limit('u1');
    redisLimit.mockRejectedValueOnce(new Error('timeout'));
    expect(await limiter.refund('u1', charge)).toBe(false);
    expect(redisLimit).toHaveBeenCalledTimes(2);
  });
});
