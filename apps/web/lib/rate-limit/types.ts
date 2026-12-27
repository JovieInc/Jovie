/**
 * Unified Rate Limiting Types
 *
 * Shared type definitions for the rate limiting system.
 */

import type { PlanId } from '@/lib/entitlements/registry';

/**
 * Result of a rate limit check
 */
export interface RateLimitResult {
  /** Whether the request is allowed */
  success: boolean;
  /** Maximum requests allowed in the window */
  limit: number;
  /** Remaining requests in the current window */
  remaining: number;
  /** When the current window resets */
  reset: Date;
  /** Optional reason for rate limit failure */
  reason?: string;
  /** Whether the backing limiter is unavailable rather than exhausted */
  unavailable?: boolean;
  /**
   * Whether the result came from the per-instance memory fallback because the
   * durable (Redis) backend was expected but unavailable. Callers on
   * user-critical paths may treat a degraded limit as advisory.
   */
  degraded?: boolean;
  /**
   * Backend that produced this decision. Reports the path actually taken,
   * not merely whether a Redis client object exists.
   */
  backend?: 'redis' | 'memory' | 'unavailable';
}

/**
 * Rate limit configuration for a specific limiter
 */
interface RateLimitConfigBase {
  /** Human-readable name for this limiter */
  name: string;
  /** Maximum requests allowed in the window */
  limit: number;
  /** Window duration (e.g., '1 m', '1 h', '1 d') */
  window: string;
  /** Redis key prefix */
  prefix: string;
  /** Whether the limiter must fail closed without Redis */
  requireRedis?: boolean;
  /** Only the canary reset consumes a shared preview budget. */
  canaryReset?: boolean;
}

export type RateLimitConfig = RateLimitConfigBase &
  (
    | {
        trafficClass: 'anonymous';
        analytics: false;
        algorithm: 'fixed-window';
        anonymousCostException?: never;
      }
    | {
        trafficClass: 'anonymous';
        analytics: false;
        algorithm: 'sliding-window';
        /** Required review receipt for an anonymous boundary that needs sliding semantics. */
        anonymousCostException: string;
      }
    | {
        trafficClass: 'authenticated' | 'internal';
        analytics: false;
        algorithm: 'fixed-window' | 'sliding-window';
        anonymousCostException?: never;
      }
  );

/**
 * Rate limit status with additional metadata
 */
export interface RateLimitStatus {
  limit: number;
  remaining: number;
  resetTime: number;
  blocked: boolean;
  retryAfterSeconds: number;
}

/** A read-only observation of the same configured bucket used by enforcement. */
export type RateLimitReadResult =
  | {
      readonly available: true;
      readonly backend: 'redis' | 'memory';
      readonly limit: number;
      readonly remaining: number;
      /** Null when the selected memory bucket has no active window. */
      readonly resetTime: number | null;
      readonly observedAt: number;
    }
  | {
      readonly available: false;
      readonly backend: 'unavailable';
    };

/**
 * Types of public endpoints for rate limiting
 */
export type PublicEndpointType = 'profile' | 'click' | 'visit';

/**
 * Types of tracking endpoints for rate limiting
 */
export type TrackingEndpointType = 'click' | 'visit';

/**
 * Key types for rate limiting
 */
export type RateLimitKeyType = 'user' | 'ip' | 'creator' | 'custom';

// ============================================================================
// Plan-Aware Rate Limiting Types
// ============================================================================

/**
 * Configuration mapping plans to rate limit configs.
 * Each plan tier can have its own rate limit configuration.
 * Plans not specified will fall back to the 'free' config.
 */
export type PlanRateLimitConfig = Partial<Record<PlanId, RateLimitConfig>> & {
  /** Required: Default config for free tier and unknown plans */
  free: RateLimitConfig;
};

/**
 * Plan values accepted by plan-aware rate limiters.
 * Supports known plan IDs plus arbitrary persisted string values.
 */
export type PlanInput = PlanId | (string & {}) | null | undefined;

/**
 * Options for creating a plan-aware rate limiter
 */
export interface PlanAwareLimiterOptions {
  /** Plan-to-config mapping */
  configs: PlanRateLimitConfig;
  /** Custom error message generator per plan */
  errorMessage?: (plan: PlanId | null) => string;
  /** Whether to prefer Redis over in-memory (default: true) */
  preferRedis?: boolean;
}

/**
 * A rate limiter that automatically selects the correct limiter
 * based on the user's plan tier.
 */
export interface PlanAwareRateLimiter {
  /**
   * Check rate limit for an identifier with a specific plan.
   * Automatically selects the appropriate rate limiter based on plan.
   *
   * @param identifier - The unique identifier for the rate limit (e.g., userId)
   * @param plan - The user's plan tier (null/undefined defaults to 'free')
   */
  limit(identifier: string, plan: PlanInput): Promise<RateLimitResult>;

  /**
   * Give back the one unit `charge` took. Pass the plan it was taken on, and
   * refund each charge at most once. Resolves false when nothing was returned.
   */
  refund(
    identifier: string,
    plan: PlanInput,
    charge: RateLimitResult
  ): Promise<boolean>;

  /**
   * Get current status without incrementing the counter.
   * Uses the appropriate limiter based on plan.
   *
   * @param identifier - The unique identifier for the rate limit
   * @param plan - The user's plan tier (null/undefined defaults to 'free')
   */
  getStatus(identifier: string, plan: PlanInput): RateLimitStatus;

  /** Read authoritative quota without consuming it; unavailable never becomes a local balance. */
  readStatus(identifier: string, plan: PlanInput): Promise<RateLimitReadResult>;

  /**
   * Check if the request would be rate limited (without incrementing).
   *
   * @param identifier - The unique identifier for the rate limit
   * @param plan - The user's plan tier (null/undefined defaults to 'free')
   */
  wouldBeRateLimited(identifier: string, plan: PlanInput): Promise<boolean>;

  /**
   * Get the configuration for a specific plan.
   *
   * @param plan - The plan tier to get config for
   */
  getConfigForPlan(plan: PlanInput): RateLimitConfig;
}
