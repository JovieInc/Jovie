/**
 * Unified Rate Limiter
 *
 * A rate limiter that uses Redis when available and falls back to in-memory storage.
 * Provides a consistent interface regardless of the underlying storage mechanism.
 */

import * as Sentry from '@sentry/nextjs';
import type { Ratelimit } from '@upstash/ratelimit';
import { env } from '@/lib/env-server';
import { scheduleAfter } from '@/lib/next/schedule-after';
import {
  closeRedisQuotaCircuit,
  isRedisQuotaCircuitOpen,
  noteRedisCommandFailure,
} from '@/lib/redis';
import { classifyRedisFailure } from '@/lib/redis-operability';
import {
  type RedisStoreKind,
  redisStoreEnvFrom,
  selectRedisStore,
  warnRedisStoreDecision,
} from '@/lib/redis-store';
import { withTimeout } from '@/lib/resilience/primitives';
import { parseWindowToMs } from './config';
import { MemoryRateLimiter } from './memory-limiter';
import {
  limitInPreviewLedger,
  readPreviewLedger,
  refundInPreviewLedger,
} from './preview-ledger-limiter';
import { createRedisRateLimiter, isRedisAvailable } from './redis-limiter';
import type {
  RateLimitConfig,
  RateLimitReadResult,
  RateLimitResult,
  RateLimitStatus,
} from './types';

export type RateLimiterBackend = 'redis' | 'memory';

const REDIS_RATE_LIMIT_TIMEOUT_MS = 750;

/**
 * Circuit breaker for a dead/degraded Redis backend.
 *
 * When a Redis call fails (error or timeout), the circuit opens for a short
 * TTL and all limiters skip the Redis call (and its 750ms timeout budget)
 * during that window, going straight to the memory fallback. This prevents
 * every rate-limited route from paying +750ms latency per request while the
 * Redis backend is down (e.g. an archived Upstash DB).
 *
 * Module-level by design: serverless instances share limiter modules, and the
 * failure signal applies to the shared Redis backend, not a single limiter.
 */
const REDIS_CIRCUIT_OPEN_MS = 30_000;
let redisCircuitOpenUntil = 0;

function countRedisMetric(
  name: string,
  value: number,
  attributes: Record<string, string>
): void {
  if (!('metrics' in Sentry)) return;
  Sentry.metrics.count(name, value, { attributes });
}

export function estimateRateLimitCommandUpperBound(
  config: RateLimitConfig
): number {
  const algorithmCommands = config.algorithm === 'sliding-window' ? 5 : 3;
  return algorithmCommands + (config.analytics ? 1 : 0);
}

function isRedisCircuitOpen(): boolean {
  return Date.now() < redisCircuitOpenUntil || isRedisQuotaCircuitOpen();
}

function openRedisCircuit(error: unknown): void {
  noteRedisCommandFailure(error);
  if (classifyRedisFailure(error) === 'quota_exceeded') return;
  redisCircuitOpenUntil = Date.now() + REDIS_CIRCUIT_OPEN_MS;
}

/** Test-only helper to reset the shared Redis circuit breaker. */
export function resetRedisCircuitBreaker(): void {
  redisCircuitOpenUntil = 0;
  closeRedisQuotaCircuit();
}

/**
 * Options for creating a rate limiter
 */
export interface RateLimiterOptions {
  /** Whether to prefer Redis over in-memory (default: true) */
  preferRedis?: boolean;
  /** Whether Redis is required and memory fallback must be disabled */
  requireRedis?: boolean;
  /** Whether to log warnings when falling back to memory (default: true in production) */
  warnOnFallback?: boolean;
  /** Custom logger function */
  logger?: (message: string) => void;
}

/**
 * Unified Rate Limiter
 *
 * Automatically uses Redis when available, falls back to in-memory otherwise.
 */
export class RateLimiter {
  private readonly config: RateLimitConfig;
  private redisLimiter: Ratelimit | null;
  private readonly memoryLimiter: MemoryRateLimiter;
  private readonly options: Required<RateLimiterOptions>;
  private readonly storeKind: RedisStoreKind;
  /**
   * requireRedis fail-closed applies only when the selected store is Upstash.
   * Non-production intentionally selects the in-memory limiter instead.
   */
  private readonly failClosed: boolean;
  /** Staging only: this limit must hold, so it counts in Postgres. */
  private readonly inPreviewLedger: boolean;

  constructor(config: RateLimitConfig, options: RateLimiterOptions = {}) {
    this.config = config;
    this.options = {
      preferRedis: options.preferRedis ?? true,
      requireRedis: options.requireRedis ?? config.requireRedis ?? false,
      warnOnFallback: options.warnOnFallback ?? env.NODE_ENV === 'production',
      logger:
        options.logger ??
        ((msg: string) =>
          Sentry.addBreadcrumb({
            category: 'rate-limiter',
            message: msg,
            level: 'warning',
          })),
    };

    const decision = selectRedisStore(redisStoreEnvFrom(env));
    warnRedisStoreDecision(decision);
    this.storeKind = decision.kind;
    this.failClosed = this.options.requireRedis && this.storeKind === 'upstash';
    this.inPreviewLedger =
      this.options.requireRedis && decision.previewLedger === true;

    // Memory is the selected store outside production, not a degraded fallback.
    this.redisLimiter =
      this.options.preferRedis && this.storeKind !== 'memory'
        ? createRedisRateLimiter(config)
        : null;
    this.memoryLimiter = new MemoryRateLimiter(config);
  }

  /**
   * Limiter instances are module-level singletons, so the constructor runs
   * once per process. If Redis was unresolvable at that moment (quota
   * circuit, init cooldown, cold-start blip), re-attempt resolution on the
   * request path instead of pinning the instance to the memory fallback (or
   * fail-closed unavailability) forever. getRedis() self-throttles retries
   * (30s init cooldown, quota circuit), so a Redis outage adds no network
   * traffic between attempts — the retry is a few pure in-process checks.
   */
  private resolveRedisLimiter(): Ratelimit | null {
    if (
      this.redisLimiter ||
      !this.options.preferRedis ||
      this.storeKind === 'memory'
    ) {
      return this.redisLimiter;
    }
    this.redisLimiter = createRedisRateLimiter(this.config);
    return this.redisLimiter;
  }

  /**
   * Check rate limit for an identifier
   * Returns a consistent result regardless of backend
   */
  async limit(identifier: string): Promise<RateLimitResult> {
    if (this.inPreviewLedger) {
      try {
        return await limitInPreviewLedger(this.config, identifier);
      } catch (error) {
        this.options.logger(
          `[RateLimit:${this.config.name}] Preview ledger error, failing closed: ${error}`
        );
        return this.unavailable();
      }
    }

    if (this.storeKind === 'memory') {
      const memoryResult = await this.memoryLimiter.limit(identifier);
      return { ...memoryResult, backend: 'memory' };
    }

    // Try Redis first if available and the shared failure circuit is closed.
    // resolveRedisLimiter() re-attempts construction when the constructor
    // could not reach Redis (JOV-6743 recovery).
    const redisLimiter = this.resolveRedisLimiter();
    if (redisLimiter && !isRedisCircuitOpen()) {
      try {
        const result = await withTimeout(redisLimiter.limit(identifier), {
          timeoutMs: REDIS_RATE_LIMIT_TIMEOUT_MS,
          context: `rate-limit:${this.config.name}`,
          timeoutMessage: `[RateLimit:${this.config.name}] Redis timeout`,
        });
        // Upstash analytics fires a background POST and returns it as `pending`.
        // Register it with Next.js after() so the runtime keeps the function
        // alive long enough to complete it — without this the promise is
        // deferred to the next invocation, bloating that trace by 54+ seconds.
        if (result.pending) {
          scheduleAfter(() => result.pending.catch(console.error));
        }
        // Sentry's metric aggregator turns this bounded-cardinality count into
        // a pre-failure command-volume signal. Values use the provider's
        // documented per-decision upper bound; Global write replication is
        // applied separately in the operations dashboard/alert calculation.
        countRedisMetric(
          'redis.rate_limit_command_estimate',
          estimateRateLimitCommandUpperBound(this.config),
          {
            limiter: this.config.prefix,
            algorithm: this.config.algorithm,
            traffic_class: this.config.trafficClass,
          }
        );
        return {
          success: result.success,
          limit: result.limit,
          remaining: result.remaining,
          reset: new Date(result.reset),
          reason: result.success
            ? undefined
            : `${this.config.name} rate limit exceeded`,
          backend: 'redis',
        };
      } catch (error) {
        // Open the circuit so subsequent requests skip the Redis timeout
        // entirely while the backend is known-degraded. Mandatory limiters
        // fail closed below; advisory limiters may use per-instance memory.
        const failureKind = classifyRedisFailure(error);
        openRedisCircuit(error);
        countRedisMetric('redis.rate_limit_failure', 1, {
          failure_kind: failureKind,
          limiter: this.config.prefix,
        });
        if (!this.failClosed) {
          const message = `[RateLimit:${this.config.name}] Redis error, falling back to in-memory: ${error}`;
          console.error(message);
          this.options.logger(message);
        } else {
          this.options.logger(
            `[RateLimit:${this.config.name}] Redis error, failing closed: ${error}`
          );
        }
      }
    }

    if (this.failClosed) return this.unavailable();

    // Fall back to in-memory. When Redis was expected (preferRedis), flag the
    // result as degraded so user-critical callers can treat it as advisory —
    // a per-instance memory bucket over-blocks real users behind shared IPs
    // (mobile CGNAT) during a Redis outage.
    const memoryResult = await this.memoryLimiter.limit(identifier);
    if (this.options.preferRedis) {
      return { ...memoryResult, degraded: true, backend: 'memory' };
    }
    return { ...memoryResult, backend: 'memory' };
  }

  private unavailable(): RateLimitResult {
    return {
      success: false,
      limit: this.config.limit,
      remaining: 0,
      reset: new Date(Date.now() + parseWindowToMs(this.config.window)),
      reason: `${this.config.name} rate limiter is temporarily unavailable`,
      unavailable: true,
      backend: 'unavailable',
    };
  }

  /**
   * Give back the one unit that `charge` took, on the backend that took it.
   * Callers must refund a charge at most once. A refund that may have reached
   * Redis is never retried, and a charge whose window has ended is left alone.
   */
  async refund(identifier: string, charge: RateLimitResult): Promise<boolean> {
    if (!charge.success || Date.now() >= charge.reset.getTime()) return false;
    if (charge.backend === 'memory') {
      this.memoryLimiter.refund(identifier, charge.reset.getTime());
      return true;
    }
    if (charge.backend === 'postgres') {
      return refundInPreviewLedger(this.config, identifier, charge).then(
        () => true,
        () => false
      );
    }
    if (charge.backend !== 'redis') return false;

    const redisLimiter = this.resolveRedisLimiter();
    if (!redisLimiter || isRedisCircuitOpen()) return false;
    try {
      await withTimeout(redisLimiter.limit(identifier, { rate: -1 }), {
        timeoutMs: REDIS_RATE_LIMIT_TIMEOUT_MS,
        context: `rate-limit-refund:${this.config.name}`,
        timeoutMessage: `[RateLimit:${this.config.name}] Redis timeout`,
      });
      return true;
    } catch (error) {
      openRedisCircuit(error);
      countRedisMetric('redis.rate_limit_failure', 1, {
        failure_kind: classifyRedisFailure(error),
        limiter: this.config.prefix,
      });
      return false;
    }
  }

  /**
   * Read the enforcement bucket without consuming quota. A Redis outage cannot
   * be represented by the unrelated local counter, even for advisory limiters.
   * Keep the synchronous legacy getStatus API separate until callers migrate.
   */
  async readStatus(identifier: string): Promise<RateLimitReadResult> {
    if (this.inPreviewLedger) {
      return readPreviewLedger(this.config, identifier).catch(() => ({
        available: false as const,
        backend: 'unavailable' as const,
      }));
    }
    if (
      this.storeKind === 'memory' ||
      (!this.options.preferRedis && !this.failClosed)
    ) {
      const status = this.memoryLimiter.getStatus(identifier);
      return {
        available: true,
        backend: 'memory',
        limit: status.limit,
        remaining: status.remaining,
        // Memory counters only start a window on the first consumed request.
        resetTime: status.remaining === status.limit ? null : status.resetTime,
        observedAt: Date.now(),
      };
    }

    const redisLimiter = this.resolveRedisLimiter();
    if (!redisLimiter || isRedisCircuitOpen()) {
      return { available: false, backend: 'unavailable' };
    }

    try {
      const result = await withTimeout(redisLimiter.getRemaining(identifier), {
        timeoutMs: REDIS_RATE_LIMIT_TIMEOUT_MS,
        context: `rate-limit-read:${this.config.name}`,
        timeoutMessage: `[RateLimit:${this.config.name}] Redis read timeout`,
      });
      if (
        !Number.isFinite(result.limit) ||
        result.limit < 0 ||
        !Number.isFinite(result.remaining) ||
        result.remaining < 0 ||
        result.remaining > result.limit ||
        !Number.isFinite(result.reset) ||
        result.reset <= Date.now() ||
        Number.isNaN(new Date(result.reset).getTime())
      ) {
        return { available: false, backend: 'unavailable' };
      }
      return {
        available: true,
        backend: 'redis',
        limit: result.limit,
        remaining: result.remaining,
        resetTime: result.reset,
        observedAt: Date.now(),
      };
    } catch (error) {
      openRedisCircuit(error);
      countRedisMetric('redis.rate_limit_failure', 1, {
        failure_kind: classifyRedisFailure(error),
        limiter: this.config.prefix,
      });
      return { available: false, backend: 'unavailable' };
    }
  }

  /**
   * Get current status without incrementing the counter
   */
  getStatus(identifier: string): RateLimitStatus {
    return this.memoryLimiter.getStatus(identifier);
  }

  /**
   * Check if the request would be rate limited (without incrementing)
   */
  async wouldBeRateLimited(identifier: string): Promise<boolean> {
    const status = this.getStatus(identifier);
    return status.blocked;
  }

  /**
   * Get the active backend type
   */
  getBackend(): RateLimiterBackend {
    return this.redisLimiter ? 'redis' : 'memory';
  }

  /**
   * Check if Redis backend is active
   */
  isRedisActive(): boolean {
    return this.redisLimiter !== null;
  }

  /**
   * Get the limiter configuration
   */
  getConfig(): RateLimitConfig {
    return this.config;
  }

  /**
   * Reset rate limit for an identifier (memory only - Redis uses TTL)
   */
  reset(identifier: string): void {
    this.memoryLimiter.reset(identifier);
  }
}

/**
 * Create a rate limiter with the given configuration
 */
export function createRateLimiter(
  config: RateLimitConfig,
  options?: RateLimiterOptions
): RateLimiter {
  return new RateLimiter(config, options);
}

/**
 * Check if rate limiting is enabled (Redis available)
 */
export function isRateLimitingEnabled(): boolean {
  return isRedisAvailable();
}
