import { beforeEach, describe, expect, it, vi } from 'vitest';

// ── Hoisted mocks ──────────────────────────────────────────────────────
const {
  mockRedisLimiter,
  mockMemoryInstance,
  mockIsRedisAvailable,
  MockMemoryClass,
} = vi.hoisted(() => {
  const mockMemoryInstance = {
    limit: vi.fn(),
    getStatus: vi.fn(),
    reset: vi.fn(),
    getConfig: vi.fn(),
  };

  // Must be a real class so `new MemoryRateLimiter(config)` works
  class MockMemoryClass {
    static mock = { calls: [] as any[], instances: [] as any[] };
    constructor(...args: any[]) {
      MockMemoryClass.mock.calls.push(args);
      MockMemoryClass.mock.instances.push(this);
      return mockMemoryInstance as any;
    }
  }

  return {
    mockRedisLimiter: {
      limit: vi.fn(),
      getRemaining: vi.fn(),
    },
    mockMemoryInstance,
    mockIsRedisAvailable: vi.fn(),
    MockMemoryClass,
  };
});

const mockCreateRedisRateLimiter = vi.hoisted(() => vi.fn());
const mockSentryMetricCount = vi.hoisted(() => vi.fn());
const mockAfter = vi.hoisted(() => vi.fn());
const mockEnv = vi.hoisted(() => ({
  NODE_ENV: 'production' as string,
  VERCEL_ENV: 'production' as string | undefined,
  CI: undefined as string | undefined,
  E2E_TEST_MODE: undefined as string | undefined,
  VITEST: undefined as string | undefined,
  UPSTASH_REDIS_REST_URL: undefined as string | undefined,
  UPSTASH_REDIS_REST_TOKEN: undefined as string | undefined,
  REDIS_URL: undefined as string | undefined,
  JOVIE_ALLOW_PRODUCTION_UPSTASH: undefined as string | undefined,
}));

vi.mock('@/lib/rate-limit/redis-limiter', () => ({
  createRedisRateLimiter: mockCreateRedisRateLimiter,
  isRedisAvailable: mockIsRedisAvailable,
}));

vi.mock('@/lib/rate-limit/memory-limiter', () => ({
  MemoryRateLimiter: MockMemoryClass,
}));

vi.mock('@sentry/nextjs', () => ({
  getClient: vi.fn(() => undefined),
  addBreadcrumb: vi.fn(),
  captureMessage: vi.fn(),
  metrics: { count: mockSentryMetricCount },
}));

vi.mock('@/lib/env-server', () => ({
  env: mockEnv,
}));

vi.mock('next/server', () => ({
  after: mockAfter,
}));

// ── Imports (after mocks) ──────────────────────────────────────────────
import {
  createRateLimiter,
  estimateRateLimitCommandUpperBound,
  isRateLimitingEnabled,
  RateLimiter,
  resetRedisCircuitBreaker,
} from '@/lib/rate-limit/rate-limiter';
import type { RateLimitConfig } from '@/lib/rate-limit/types';

// ── Helpers ────────────────────────────────────────────────────────────
const baseConfig = {
  name: 'test-limiter',
  limit: 10,
  window: '1m',
  prefix: 'test',
  analytics: false,
  algorithm: 'fixed-window',
  trafficClass: 'internal',
} as const satisfies RateLimitConfig;

// ── Tests ──────────────────────────────────────────────────────────────
describe('rate-limiter.ts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRedisCircuitBreaker();
    mockEnv.NODE_ENV = 'production';
    mockEnv.VERCEL_ENV = 'production';
    mockEnv.CI = undefined;
    mockEnv.E2E_TEST_MODE = undefined;
    mockEnv.VITEST = undefined;
    mockEnv.UPSTASH_REDIS_REST_URL = undefined;
    mockEnv.UPSTASH_REDIS_REST_TOKEN = undefined;
    mockEnv.REDIS_URL = undefined;
    mockEnv.JOVIE_ALLOW_PRODUCTION_UPSTASH = undefined;
    MockMemoryClass.mock.calls = [];
    MockMemoryClass.mock.instances = [];
    mockAfter.mockReset();
    mockAfter.mockImplementation(() => undefined);
    // Default: Redis is available (factory returns the mock)
    mockCreateRedisRateLimiter.mockReturnValue(mockRedisLimiter);
    mockIsRedisAvailable.mockReturnValue(true);
  });

  it('reports a pre-failure upper-bound command estimate by limiter', async () => {
    mockRedisLimiter.limit.mockResolvedValue({
      success: true,
      limit: 10,
      remaining: 9,
      reset: Date.now() + 60_000,
    });
    const limiter = new RateLimiter(baseConfig);

    await limiter.limit('normal-browser');

    expect(estimateRateLimitCommandUpperBound(baseConfig)).toBe(3);
    expect(mockSentryMetricCount).toHaveBeenCalledWith(
      'redis.rate_limit_command_estimate',
      3,
      {
        attributes: {
          algorithm: 'fixed-window',
          limiter: 'test',
          traffic_class: 'internal',
        },
      }
    );
  });

  // ── 1. Factory ─────────────────────────────────────────────────────
  describe('createRateLimiter()', () => {
    it('returns a RateLimiter instance', () => {
      const limiter = createRateLimiter(baseConfig);
      expect(limiter).toBeInstanceOf(RateLimiter);
    });

    it('passes config and options through to the constructor', () => {
      const logger = vi.fn();
      const limiter = createRateLimiter(baseConfig, {
        preferRedis: false,
        logger,
      });
      expect(limiter.getBackend()).toBe('memory');
    });
  });

  // ── 2. Backend selection ───────────────────────────────────────────
  describe('backend selection', () => {
    it('uses redis backend when Redis is available and preferRedis is true', () => {
      const limiter = new RateLimiter(baseConfig, { preferRedis: true });
      expect(limiter.getBackend()).toBe('redis');
      expect(limiter.isRedisActive()).toBe(true);
    });

    it('uses memory backend when preferRedis is false', () => {
      const limiter = new RateLimiter(baseConfig, { preferRedis: false });
      expect(limiter.getBackend()).toBe('memory');
      expect(limiter.isRedisActive()).toBe(false);
    });

    it('falls back to memory when Redis is unavailable', () => {
      mockCreateRedisRateLimiter.mockReturnValue(null);
      const limiter = new RateLimiter(baseConfig);
      expect(limiter.getBackend()).toBe('memory');
      expect(limiter.isRedisActive()).toBe(false);
    });

    it('does not emit a second fallback warning after the Redis factory', () => {
      mockCreateRedisRateLimiter.mockReturnValue(null);
      const logger = vi.fn();
      new RateLimiter(baseConfig, { warnOnFallback: true, logger });
      expect(logger).not.toHaveBeenCalled();
    });

    it('does not log when warnOnFallback is false', () => {
      mockCreateRedisRateLimiter.mockReturnValue(null);
      const logger = vi.fn();
      new RateLimiter(baseConfig, { warnOnFallback: false, logger });
      expect(logger).not.toHaveBeenCalled();
    });
  });

  // ── 3. limit() ────────────────────────────────────────────────────
  describe('limit()', () => {
    it('returns success result from Redis when allowed', async () => {
      const resetMs = Date.now() + 60_000;
      mockRedisLimiter.limit.mockResolvedValue({
        success: true,
        limit: 10,
        remaining: 9,
        reset: resetMs,
      });

      const limiter = new RateLimiter(baseConfig);
      const result = await limiter.limit('user-1');

      expect(result.success).toBe(true);
      expect(result.limit).toBe(10);
      expect(result.remaining).toBe(9);
      expect(result.reset).toBeInstanceOf(Date);
      expect(result.reset.getTime()).toBe(resetMs);
      expect(result.reason).toBeUndefined();
      expect(result.backend).toBe('redis');
    });

    it('returns rate-limited result from Redis when exceeded', async () => {
      mockRedisLimiter.limit.mockResolvedValue({
        success: false,
        limit: 10,
        remaining: 0,
        reset: Date.now() + 60_000,
      });

      const limiter = new RateLimiter(baseConfig);
      const result = await limiter.limit('user-1');

      expect(result.success).toBe(false);
      expect(result.remaining).toBe(0);
      expect(result.reason).toBe('test-limiter rate limit exceeded');
      expect(result.backend).toBe('redis');
    });

    it('persists limits across new limiter instances when using Redis backend', async () => {
      const counters = new Map<string, number>();
      mockCreateRedisRateLimiter.mockImplementation(() => ({
        limit: vi.fn(async (identifier: string) => {
          const next = (counters.get(identifier) ?? 0) + 1;
          counters.set(identifier, next);
          return {
            success: next <= 2,
            limit: 2,
            remaining: Math.max(0, 2 - next),
            reset: Date.now() + 60_000,
          };
        }),
      }));

      const firstInstance = new RateLimiter({ ...baseConfig, limit: 2 });
      await firstInstance.limit('user:redeploy');
      await firstInstance.limit('user:redeploy');

      const secondInstance = new RateLimiter({ ...baseConfig, limit: 2 });
      const result = await secondInstance.limit('user:redeploy');

      expect(result.success).toBe(false);
      expect(result.remaining).toBe(0);
    });

    it('falls back to memory limiter when Redis throws', async () => {
      const logger = vi.fn();
      mockRedisLimiter.limit.mockRejectedValue(new Error('Redis down'));

      const memoryResult = {
        success: true,
        limit: 10,
        remaining: 8,
        reset: new Date(),
      };
      mockMemoryInstance.limit.mockResolvedValue(memoryResult);

      const limiter = new RateLimiter(baseConfig, { logger });
      const result = await limiter.limit('user-1');

      expect(logger).toHaveBeenCalledWith(
        expect.stringContaining('Redis error')
      );
      expect(mockSentryMetricCount).toHaveBeenCalledWith(
        'redis.rate_limit_failure',
        1,
        expect.objectContaining({
          attributes: expect.objectContaining({
            failure_kind: 'unavailable',
            limiter: 'test',
          }),
        })
      );
      expect(result).toEqual({
        ...memoryResult,
        degraded: true,
        backend: 'memory',
      });
    });

    it('uses memory limiter directly (flagged degraded) when Redis is not configured', async () => {
      mockCreateRedisRateLimiter.mockReturnValue(null);
      const memoryResult = {
        success: true,
        limit: 10,
        remaining: 7,
        reset: new Date(),
      };
      mockMemoryInstance.limit.mockResolvedValue(memoryResult);

      const limiter = new RateLimiter(baseConfig, { warnOnFallback: false });
      const result = await limiter.limit('user-1');

      expect(result).toEqual({
        ...memoryResult,
        degraded: true,
        backend: 'memory',
      });
      expect(mockRedisLimiter.limit).not.toHaveBeenCalled();
    });

    it('does not flag memory results as degraded when preferRedis is false', async () => {
      const memoryResult = {
        success: true,
        limit: 10,
        remaining: 7,
        reset: new Date(),
      };
      mockMemoryInstance.limit.mockResolvedValue(memoryResult);

      const limiter = new RateLimiter(baseConfig, { preferRedis: false });
      const result = await limiter.limit('user-1');

      expect(result).toEqual({ ...memoryResult, backend: 'memory' });
      expect(result.degraded).toBeUndefined();
    });

    it('returns bounded failure when Redis is unavailable and config.requireRedis is true', async () => {
      mockCreateRedisRateLimiter.mockReturnValue(null);

      const limiter = new RateLimiter(
        { ...baseConfig, requireRedis: true },
        { warnOnFallback: false }
      );
      const result = await limiter.limit('user-1');

      expect(result.success).toBe(false);
      expect(result.limit).toBe(baseConfig.limit);
      expect(result.remaining).toBe(0);
      expect(result.reason).toContain('temporarily unavailable');
      expect(result.unavailable).toBe(true);
      expect(result.backend).toBe('unavailable');
      expect(mockMemoryInstance.limit).not.toHaveBeenCalled();
    });

    it('still fail-closes in production when E2E and CI flags are set', async () => {
      mockEnv.NODE_ENV = 'test';
      mockEnv.CI = 'true';
      mockEnv.E2E_TEST_MODE = '1';
      mockEnv.VERCEL_ENV = 'production';
      mockCreateRedisRateLimiter.mockReturnValue(null);

      const limiter = new RateLimiter(
        { ...baseConfig, requireRedis: true },
        { warnOnFallback: false }
      );
      const result = await limiter.limit('user-1');

      expect(result.success).toBe(false);
      expect(result.unavailable).toBe(true);
      expect(result.backend).toBe('unavailable');
      expect(mockMemoryInstance.limit).not.toHaveBeenCalled();
    });

    it('uses the in-memory store outside production even when requireRedis is set', async () => {
      mockEnv.NODE_ENV = 'test';
      mockEnv.VERCEL_ENV = undefined;
      mockEnv.CI = 'true';
      mockCreateRedisRateLimiter.mockReturnValue(null);
      const memoryResult = {
        success: true,
        limit: 10,
        remaining: 9,
        reset: new Date(),
      };
      mockMemoryInstance.limit.mockResolvedValue(memoryResult);

      const limiter = new RateLimiter(
        { ...baseConfig, requireRedis: true },
        { warnOnFallback: false }
      );
      const result = await limiter.limit('preview-user');

      expect(mockCreateRedisRateLimiter).not.toHaveBeenCalled();
      expect(result).toEqual({ ...memoryResult, backend: 'memory' });
      expect(result.degraded).toBeUndefined();
      expect(result.unavailable).toBeUndefined();
    });

    it('uses the in-memory store on Vercel preview', async () => {
      mockEnv.NODE_ENV = 'production';
      mockEnv.VERCEL_ENV = 'preview';
      const memoryResult = {
        success: true,
        limit: 10,
        remaining: 8,
        reset: new Date(),
      };
      mockMemoryInstance.limit.mockResolvedValue(memoryResult);

      const limiter = new RateLimiter(
        { ...baseConfig, requireRedis: true },
        { warnOnFallback: false }
      );
      const result = await limiter.limit('preview-user');

      expect(mockCreateRedisRateLimiter).not.toHaveBeenCalled();
      expect(result.backend).toBe('memory');
      expect(result.success).toBe(true);
    });

    it('returns bounded failure when Redis throws and requireRedis is true', async () => {
      mockRedisLimiter.limit.mockRejectedValue(new Error('Redis down'));

      const limiter = new RateLimiter(baseConfig, {
        requireRedis: true,
        warnOnFallback: false,
      });
      const result = await limiter.limit('user-1');

      expect(result.success).toBe(false);
      expect(result.remaining).toBe(0);
      expect(result.reason).toContain('temporarily unavailable');
      expect(result.backend).toBe('unavailable');
      expect(mockMemoryInstance.limit).not.toHaveBeenCalled();
    });

    it('does not use memory after a quota, timeout, or connection failure when Redis is required', async () => {
      const failures = [
        new Error('ERR max requests limit exceeded. Limit: 500000'),
        Object.assign(new Error('[RateLimit:test-limiter] Redis timeout'), {
          name: 'TimeoutError',
        }),
        new Error('connect ECONNREFUSED'),
      ];

      for (const error of failures) {
        resetRedisCircuitBreaker();
        mockRedisLimiter.limit.mockRejectedValueOnce(error);
        const limiter = new RateLimiter(baseConfig, {
          requireRedis: true,
          warnOnFallback: false,
        });
        const result = await limiter.limit('spend-user');
        expect(result.success).toBe(false);
        expect(result.unavailable).toBe(true);
        expect(result.backend).toBe('unavailable');
        expect(mockMemoryInstance.limit).not.toHaveBeenCalled();
      }
    });
  });

  // ── 3b. Circuit breaker ───────────────────────────────────────────
  describe('circuit breaker', () => {
    it('skips Redis for subsequent requests after a Redis failure', async () => {
      mockRedisLimiter.limit.mockRejectedValue(new Error('Redis down'));
      const memoryResult = {
        success: true,
        limit: 10,
        remaining: 9,
        reset: new Date(),
      };
      mockMemoryInstance.limit.mockResolvedValue(memoryResult);

      const limiter = new RateLimiter(baseConfig, { warnOnFallback: false });

      // First call hits Redis, fails, opens the circuit
      await limiter.limit('user-1');
      expect(mockRedisLimiter.limit).toHaveBeenCalledTimes(1);

      // Second call skips Redis entirely while the circuit is open
      const result = await limiter.limit('user-1');
      expect(mockRedisLimiter.limit).toHaveBeenCalledTimes(1);
      expect(result.degraded).toBe(true);
    });

    it('shares the open circuit across limiter instances', async () => {
      mockRedisLimiter.limit.mockRejectedValue(new Error('Redis down'));
      mockMemoryInstance.limit.mockResolvedValue({
        success: true,
        limit: 10,
        remaining: 9,
        reset: new Date(),
      });

      const first = new RateLimiter(baseConfig, { warnOnFallback: false });
      await first.limit('user-1');
      expect(mockRedisLimiter.limit).toHaveBeenCalledTimes(1);

      const second = new RateLimiter(baseConfig, { warnOnFallback: false });
      await second.limit('user-1');
      expect(mockRedisLimiter.limit).toHaveBeenCalledTimes(1);
    });

    it('does not open the circuit when after() hits the Vercel IPC socket (JOV-5605)', async () => {
      mockAfter.mockImplementation(() => {
        throw new Error('connect ECONNREFUSED /opt/vercel/ipc.sock');
      });
      mockRedisLimiter.limit.mockResolvedValue({
        success: true,
        limit: 10,
        remaining: 9,
        reset: Date.now() + 60_000,
        pending: Promise.resolve(),
      });

      const limiter = new RateLimiter(baseConfig, { warnOnFallback: false });
      const result = await limiter.limit('user-1');

      expect(result.success).toBe(true);
      expect(result.degraded).toBeUndefined();
      expect(mockMemoryInstance.limit).not.toHaveBeenCalled();

      await limiter.limit('user-1');
      expect(mockRedisLimiter.limit).toHaveBeenCalledTimes(2);
    });

    it('retries Redis after the circuit TTL elapses', async () => {
      vi.useFakeTimers();
      try {
        mockRedisLimiter.limit.mockRejectedValueOnce(new Error('Redis down'));
        mockMemoryInstance.limit.mockResolvedValue({
          success: true,
          limit: 10,
          remaining: 9,
          reset: new Date(),
        });

        const limiter = new RateLimiter(baseConfig, { warnOnFallback: false });
        await limiter.limit('user-1');
        expect(mockRedisLimiter.limit).toHaveBeenCalledTimes(1);

        // Circuit open: Redis skipped
        await limiter.limit('user-1');
        expect(mockRedisLimiter.limit).toHaveBeenCalledTimes(1);

        // After the 30s TTL, Redis is retried
        vi.advanceTimersByTime(30_001);
        mockRedisLimiter.limit.mockResolvedValue({
          success: true,
          limit: 10,
          remaining: 9,
          reset: Date.now() + 60_000,
        });
        const result = await limiter.limit('user-1');
        expect(mockRedisLimiter.limit).toHaveBeenCalledTimes(2);
        expect(result.degraded).toBeUndefined();
      } finally {
        vi.useRealTimers();
      }
    });

    it('backs off for 15 minutes when the provider quota is exhausted', async () => {
      vi.useFakeTimers();
      try {
        mockRedisLimiter.limit.mockRejectedValueOnce(
          new Error('ERR max requests limit exceeded. Limit: 500000')
        );
        mockMemoryInstance.limit.mockResolvedValue({
          success: true,
          limit: 10,
          remaining: 9,
          reset: new Date(),
        });

        const limiter = new RateLimiter(baseConfig, { warnOnFallback: false });
        await limiter.limit('anonymous-ip');
        expect(mockSentryMetricCount).toHaveBeenCalledWith(
          'redis.rate_limit_failure',
          1,
          expect.objectContaining({
            attributes: expect.objectContaining({
              failure_kind: 'quota_exceeded',
            }),
          })
        );
        vi.advanceTimersByTime(15 * 60_000 - 1);
        await limiter.limit('anonymous-ip');
        expect(mockRedisLimiter.limit).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(1);
        mockRedisLimiter.limit.mockResolvedValue({
          success: true,
          limit: 10,
          remaining: 9,
          reset: Date.now() + 60_000,
        });
        await limiter.limit('anonymous-ip');
        expect(mockRedisLimiter.limit).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('keeps mandatory limiters fail-closed while the circuit is open, then recovers', async () => {
      vi.useFakeTimers();
      try {
        mockRedisLimiter.limit.mockRejectedValueOnce(
          new Error('ERR max requests limit exceeded. Limit: 500000')
        );
        const limiter = new RateLimiter(baseConfig, {
          requireRedis: true,
          warnOnFallback: false,
        });
        expect((await limiter.limit('checkout-ip')).backend).toBe(
          'unavailable'
        );
        expect((await limiter.limit('checkout-ip')).backend).toBe(
          'unavailable'
        );
        expect(mockRedisLimiter.limit).toHaveBeenCalledTimes(1);
        expect(mockMemoryInstance.limit).not.toHaveBeenCalled();
        vi.advanceTimersByTime(15 * 60_000);
        mockRedisLimiter.limit.mockResolvedValue({
          success: true,
          limit: 10,
          remaining: 9,
          reset: Date.now() + 60_000,
        });
        const recovered = await limiter.limit('checkout-ip');
        expect(recovered).toMatchObject({ success: true, backend: 'redis' });
        expect(mockMemoryInstance.limit).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('readStatus()', () => {
    it('reads the enforcement bucket without incrementing quota or using memory', async () => {
      const reset = Date.now() + 60_000;
      mockRedisLimiter.getRemaining.mockResolvedValue({
        limit: 10,
        remaining: 3,
        reset,
      });
      const limiter = new RateLimiter(baseConfig, { requireRedis: true });
      expect(await limiter.readStatus('user-1')).toEqual({
        available: true,
        backend: 'redis',
        limit: 10,
        remaining: 3,
        resetTime: reset,
        observedAt: expect.any(Number),
      });
      expect(mockRedisLimiter.getRemaining).toHaveBeenCalledWith('user-1');
      expect(mockRedisLimiter.limit).not.toHaveBeenCalled();
      expect(mockMemoryInstance.getStatus).not.toHaveBeenCalled();
      expect(mockMemoryInstance.limit).not.toHaveBeenCalled();
    });

    it('returns unavailable when Redis is missing instead of the empty local counter', async () => {
      mockCreateRedisRateLimiter.mockReturnValue(null);
      const limiter = new RateLimiter(baseConfig, { requireRedis: true });
      expect(await limiter.readStatus('user-1')).toEqual({
        available: false,
        backend: 'unavailable',
      });
      expect(mockMemoryInstance.getStatus).not.toHaveBeenCalled();
    });

    it('keeps failed Redis reads unavailable while the shared circuit is open', async () => {
      mockRedisLimiter.getRemaining.mockRejectedValue(new Error('offline'));
      const limiter = new RateLimiter(baseConfig, { requireRedis: true });
      expect(await limiter.readStatus('user-1')).toEqual({
        available: false,
        backend: 'unavailable',
      });
      expect(await limiter.readStatus('user-2')).toEqual({
        available: false,
        backend: 'unavailable',
      });
      expect(mockRedisLimiter.getRemaining).toHaveBeenCalledTimes(1);
      expect(mockMemoryInstance.getStatus).not.toHaveBeenCalled();
    });

    it('bounds a hanging quota read without consuming or falling back', async () => {
      vi.useFakeTimers();
      try {
        mockRedisLimiter.getRemaining.mockImplementationOnce(
          () => new Promise(() => {})
        );
        const read = new RateLimiter(baseConfig).readStatus('user-1');
        await vi.advanceTimersByTimeAsync(751);
        expect(await read).toEqual({
          available: false,
          backend: 'unavailable',
        });
        expect(mockRedisLimiter.limit).not.toHaveBeenCalled();
        expect(mockMemoryInstance.getStatus).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it.each([
      { limit: Number.NaN, remaining: 1 },
      { limit: 10, remaining: Number.NaN },
      { limit: -1, remaining: 0 },
      { limit: 10, remaining: 11 },
      { limit: 10, remaining: -1 },
      { limit: Number.POSITIVE_INFINITY, remaining: 1 },
    ])('rejects invalid finite quota observations: %j', async fields => {
      mockRedisLimiter.getRemaining.mockResolvedValue({
        ...fields,
        reset: Date.now() + 60_000,
      });
      expect(await new RateLimiter(baseConfig).readStatus('user-1')).toEqual({
        available: false,
        backend: 'unavailable',
      });
    });

    it.each([Number.NaN, 0, Date.now() - 1, 9e15])(
      'does not invent a reset for invalid timestamps (case %#)',
      async reset => {
        mockRedisLimiter.getRemaining.mockResolvedValue({
          limit: 10,
          remaining: 3,
          reset,
        });
        expect(await new RateLimiter(baseConfig).readStatus('user-1')).toEqual({
          available: false,
          backend: 'unavailable',
        });
      }
    );

    it('preserves a real zero allowance as available and exhausted', async () => {
      mockRedisLimiter.getRemaining.mockResolvedValue({
        limit: 0,
        remaining: 0,
        reset: Date.now() + 60_000,
      });
      expect(
        await new RateLimiter(baseConfig).readStatus('user-1')
      ).toMatchObject({ available: true, limit: 0, remaining: 0 });
    });

    it('reads intentional development memory without creating a reset window', async () => {
      mockEnv.NODE_ENV = 'development';
      mockEnv.VERCEL_ENV = undefined;
      mockMemoryInstance.getStatus.mockReturnValue({
        limit: 10,
        remaining: 10,
        resetTime: Date.now() + 60_000,
      });
      const limiter = new RateLimiter(baseConfig, { requireRedis: true });
      expect(await limiter.readStatus('new-user')).toMatchObject({
        available: true,
        backend: 'memory',
        remaining: 10,
        resetTime: null,
      });
      mockMemoryInstance.getStatus.mockReturnValue({
        limit: 10,
        remaining: 9,
        resetTime: 12345,
      });
      expect(await limiter.readStatus('active-user')).toMatchObject({
        available: true,
        remaining: 9,
        resetTime: 12345,
      });
      expect(mockRedisLimiter.getRemaining).not.toHaveBeenCalled();
      expect(mockMemoryInstance.limit).not.toHaveBeenCalled();
    });
  });

  // ── 4. getStatus() ───────────────────────────────────────────────
  describe('getStatus()', () => {
    it('delegates to memory limiter and returns status', () => {
      const status = {
        limit: 10,
        remaining: 5,
        resetTime: Date.now() + 30_000,
        blocked: false,
        retryAfterSeconds: 0,
      };
      mockMemoryInstance.getStatus.mockReturnValue(status);

      const limiter = new RateLimiter(baseConfig);
      const result = limiter.getStatus('user-1');

      expect(result).toEqual(status);
      expect(mockMemoryInstance.getStatus).toHaveBeenCalledWith('user-1');
    });
  });

  // ── 5. wouldBeRateLimited() ───────────────────────────────────────
  describe('wouldBeRateLimited()', () => {
    it('returns false when not blocked', async () => {
      mockMemoryInstance.getStatus.mockReturnValue({
        limit: 10,
        remaining: 5,
        resetTime: Date.now() + 30_000,
        blocked: false,
        retryAfterSeconds: 0,
      });

      const limiter = new RateLimiter(baseConfig);
      const result = await limiter.wouldBeRateLimited('user-1');
      expect(result).toBe(false);
    });

    it('returns true when blocked', async () => {
      mockMemoryInstance.getStatus.mockReturnValue({
        limit: 10,
        remaining: 0,
        resetTime: Date.now() + 30_000,
        blocked: true,
        retryAfterSeconds: 30,
      });

      const limiter = new RateLimiter(baseConfig);
      const result = await limiter.wouldBeRateLimited('user-1');
      expect(result).toBe(true);
    });
  });

  // ── 6. getBackend() ──────────────────────────────────────────────
  describe('getBackend()', () => {
    it('returns "redis" when Redis limiter is active', () => {
      const limiter = new RateLimiter(baseConfig);
      expect(limiter.getBackend()).toBe('redis');
    });

    it('returns "memory" when Redis limiter is null', () => {
      mockCreateRedisRateLimiter.mockReturnValue(null);
      const limiter = new RateLimiter(baseConfig, { warnOnFallback: false });
      expect(limiter.getBackend()).toBe('memory');
    });
  });

  // ── 7. getConfig() ───────────────────────────────────────────────
  describe('getConfig()', () => {
    it('returns the configuration passed to the constructor', () => {
      const limiter = new RateLimiter(baseConfig);
      expect(limiter.getConfig()).toEqual(baseConfig);
    });

    it('preserves analytics field', () => {
      const configWithAnalytics = { ...baseConfig, analytics: false as const };
      const limiter = new RateLimiter(configWithAnalytics);
      expect(limiter.getConfig().analytics).toBe(false);
    });
  });

  // ── 8. reset() ───────────────────────────────────────────────────
  describe('reset()', () => {
    it('delegates to memory limiter', () => {
      const limiter = new RateLimiter(baseConfig);
      limiter.reset('user-1');
      expect(mockMemoryInstance.reset).toHaveBeenCalledWith('user-1');
    });
  });

  // ── 9. isRateLimitingEnabled() ────────────────────────────────────
  describe('isRateLimitingEnabled()', () => {
    it('returns true when Redis is available', () => {
      mockIsRedisAvailable.mockReturnValue(true);
      expect(isRateLimitingEnabled()).toBe(true);
    });

    it('returns false when Redis is unavailable', () => {
      mockIsRedisAvailable.mockReturnValue(false);
      expect(isRateLimitingEnabled()).toBe(false);
    });
  });

  // ── 10. Constructor defaults and initialization ────────────────────
  describe('default options', () => {
    it('defaults preferRedis to true', () => {
      const limiter = new RateLimiter(baseConfig);
      expect(mockCreateRedisRateLimiter).toHaveBeenCalledWith(baseConfig);
      expect(limiter.isRedisActive()).toBe(true);
    });

    it('initializes MemoryRateLimiter with the config', () => {
      new RateLimiter(baseConfig);
      expect(MockMemoryClass.mock.calls).toHaveLength(1);
      expect(MockMemoryClass.mock.calls[0][0]).toEqual(baseConfig);
    });

    it('does not call createRedisRateLimiter when preferRedis is false', () => {
      mockCreateRedisRateLimiter.mockClear();
      new RateLimiter(baseConfig, { preferRedis: false });
      expect(mockCreateRedisRateLimiter).not.toHaveBeenCalled();
    });
  });

  // ── 11. Redis backend recovery (JOV-6743) ─────────────────────────
  describe('redis backend recovery', () => {
    it('re-resolves the Redis backend after construction-time unavailability', async () => {
      mockCreateRedisRateLimiter
        .mockReturnValueOnce(null) // cold start: Redis not yet resolvable
        .mockReturnValue(mockRedisLimiter); // request-path retry succeeds
      mockRedisLimiter.limit.mockResolvedValue({
        success: true,
        limit: 10,
        remaining: 9,
        reset: Date.now() + 60_000,
      });

      const limiter = new RateLimiter(baseConfig, { warnOnFallback: false });
      expect(limiter.isRedisActive()).toBe(false);

      const result = await limiter.limit('user-1');

      expect(result.backend).toBe('redis');
      expect(result.degraded).toBeUndefined();
      expect(limiter.isRedisActive()).toBe(true);
      expect(mockCreateRedisRateLimiter).toHaveBeenCalledTimes(2);
      expect(mockMemoryInstance.limit).not.toHaveBeenCalled();

      // Recovery sticks: no further factory probes on later requests
      mockCreateRedisRateLimiter.mockClear();
      await limiter.limit('user-1');
      expect(mockCreateRedisRateLimiter).not.toHaveBeenCalled();
    });

    it('keeps mandatory limiters fail-closed while Redis stays unavailable, then recovers', async () => {
      mockCreateRedisRateLimiter.mockReturnValue(null);
      const limiter = new RateLimiter(
        { ...baseConfig, requireRedis: true },
        { warnOnFallback: false }
      );

      const blocked = await limiter.limit('user-1');
      expect(blocked).toMatchObject({
        success: false,
        backend: 'unavailable',
        unavailable: true,
      });
      expect(mockMemoryInstance.limit).not.toHaveBeenCalled();

      // Redis recovers — the same instance must pick the backend back up
      // instead of pinning the process to unavailable responses.
      mockCreateRedisRateLimiter.mockReturnValue(mockRedisLimiter);
      mockRedisLimiter.limit.mockResolvedValue({
        success: true,
        limit: 10,
        remaining: 9,
        reset: Date.now() + 60_000,
      });
      const recovered = await limiter.limit('user-1');
      expect(recovered).toMatchObject({ success: true, backend: 'redis' });
      expect(mockMemoryInstance.limit).not.toHaveBeenCalled();
    });

    it('readStatus retries the Redis backend after construction-time unavailability', async () => {
      mockCreateRedisRateLimiter
        .mockReturnValueOnce(null)
        .mockReturnValue(mockRedisLimiter);
      mockRedisLimiter.getRemaining.mockResolvedValue({
        limit: 10,
        remaining: 3,
        reset: Date.now() + 60_000,
      });

      const limiter = new RateLimiter(baseConfig, { warnOnFallback: false });
      expect(await limiter.readStatus('user-1')).toMatchObject({
        available: true,
        backend: 'redis',
        remaining: 3,
      });
    });
  });
});
