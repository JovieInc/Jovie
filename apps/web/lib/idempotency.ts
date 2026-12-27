/**
 * Idempotency Utilities
 *
 * Provides distributed locking and idempotency for critical operations
 * to prevent duplicate processing of the same request.
 *
 * Uses Redis for distributed locking when available, with a local fallback
 * for development environments.
 *
 * @example
 * ```typescript
 * const result = await withIdempotency(
 *   `claim:${userId}:${spotifyArtistId}`,
 *   30, // 30 second lock
 *   async () => {
 *     return claimArtistProfile(userId, spotifyArtistId, handle);
 *   }
 * );
 * ```
 */

import { captureWarning } from '@/lib/error-tracking';
import { getRedis } from '@/lib/redis';

// ============================================================================
// Types
// ============================================================================

export interface IdempotencyResult<T> {
  success: boolean;
  data?: T;
  error?: string;
  locked?: boolean;
  backendUnavailable?: boolean;
}

export class IdempotencyError extends Error {
  constructor(
    message: string,
    public readonly key: string
  ) {
    super(message);
    this.name = 'IdempotencyError';
  }
}

export class IdempotencyBackendUnavailableError extends Error {
  constructor(public readonly key: string) {
    super('This action is temporarily unavailable. Please try again later.');
    this.name = 'IdempotencyBackendUnavailableError';
  }
}

export interface IdempotencyOptions {
  requireBackend?: boolean;
  /** Give up on Redis after this long. The client's own retries take seconds. */
  backendTimeoutMs?: number;
  /** Told when the lock holds in this process only, before the work runs. */
  onMemoryFallback?: () => void;
}

function within<T>(work: Promise<T>, ms?: number): Promise<T> {
  if (!ms) return work;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Redis timed out')), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

// ============================================================================
// In-Memory Fallback Store
// ============================================================================

const memoryLocks = new Map<string, number>();
const MEMORY_CLEANUP_INTERVAL = 60_000; // 1 minute
type MemoryCleanupTimer = ReturnType<typeof setInterval> & {
  readonly unref?: () => void;
};

/**
 * Clean up expired memory locks
 */
function cleanupMemoryLocks(): void {
  const now = Date.now();
  for (const [key, expiresAt] of memoryLocks.entries()) {
    if (now >= expiresAt) {
      memoryLocks.delete(key);
    }
  }
}

// Run cleanup periodically
if (typeof setInterval !== 'undefined') {
  const cleanupTimer = setInterval(
    cleanupMemoryLocks,
    MEMORY_CLEANUP_INTERVAL
  ) as MemoryCleanupTimer;
  cleanupTimer.unref?.();
}

// ============================================================================
// Lock Operations
// ============================================================================

/**
 * Acquire an idempotency lock.
 *
 * @param key - Unique key for the operation
 * @param ttlSeconds - Lock TTL in seconds
 * @returns true if lock acquired, false if already locked
 */
type AcquireLockResult = 'acquired' | 'locked' | 'backend_unavailable';

async function acquireLock(
  key: string,
  ttlSeconds: number,
  options: IdempotencyOptions = {}
): Promise<AcquireLockResult> {
  const lockKey = `idempotency:${key}`;
  const redis = getRedis();

  // In-process mutual exclusion across backend flaps: a live memory lock means
  // this process is already running the operation, even if Redis has since
  // recovered and would hand out a fresh distributed lock.
  const now = Date.now();
  const expiresAt = memoryLocks.get(lockKey);
  if (expiresAt && now < expiresAt) {
    return 'locked';
  }

  if (redis) {
    try {
      const result = await within(
        redis.set(lockKey, '1', { nx: true, ex: ttlSeconds }),
        options.backendTimeoutMs
      );
      if (result === 'OK') {
        // Mirror in memory so a mid-operation Redis flap cannot hand the same
        // key to a fallback acquire in this process.
        memoryLocks.set(lockKey, now + ttlSeconds * 1000);
        return 'acquired';
      }
      return 'locked';
    } catch {
      if (options.requireBackend) {
        return 'backend_unavailable';
      }
    }
  } else if (options.requireBackend) {
    return 'backend_unavailable';
  }

  // Fallback to memory-based locking. Re-check after the awaited Redis attempt:
  // a concurrent in-process caller may have acquired the fallback lock in the
  // meantime.
  const fallbackExpiresAt = memoryLocks.get(lockKey);
  if (fallbackExpiresAt && fallbackExpiresAt > Date.now()) {
    return 'locked';
  }
  memoryLocks.set(lockKey, Date.now() + ttlSeconds * 1000);
  options.onMemoryFallback?.();
  return 'acquired';
}

/**
 * Release an idempotency lock.
 *
 * @param key - Unique key for the operation
 */
async function releaseLock(
  key: string,
  backendTimeoutMs?: number
): Promise<void> {
  const lockKey = `idempotency:${key}`;
  const redis = getRedis();

  // Always clear the in-process fallback lock: acquire may have used it while
  // Redis was erroring, and a leaked entry would falsely report "in progress"
  // until its TTL. Deleting is a no-op when the lock lives only in Redis.
  memoryLocks.delete(lockKey);

  if (redis) {
    try {
      await within(redis.del(lockKey), backendTimeoutMs);
    } catch (error) {
      // A failed release must not mask the wrapped operation's outcome —
      // the lock still expires via its TTL. Report so the outage stays
      // observable without turning successful work into a failure.
      captureWarning('Idempotency lock release failed', error, {
        context: 'idempotency.releaseLock',
        key,
      }).catch(() => {});
    }
  }
}

/**
 * Check if a lock exists without acquiring it.
 *
 * @param key - Unique key for the operation
 * @returns true if locked, false otherwise
 */
export async function isLocked(key: string): Promise<boolean> {
  const lockKey = `idempotency:${key}`;
  const redis = getRedis();

  if (redis) {
    try {
      if ((await redis.exists(lockKey)) === 1) {
        return true;
      }
    } catch {
      // Redis unreachable — fall back to the in-process lock state so callers
      // still get a truthful answer during a cache outage.
    }
  }

  const expiresAt = memoryLocks.get(lockKey);
  return !!expiresAt && Date.now() < expiresAt;
}

// ============================================================================
// Main Idempotency Function
// ============================================================================

/**
 * Execute an operation with idempotency protection.
 *
 * Ensures that only one instance of the operation runs at a time for a given key.
 * If another operation with the same key is in progress, throws an IdempotencyError.
 *
 * @param key - Unique key for the operation (e.g., `claim:${userId}:${artistId}`)
 * @param ttlSeconds - How long to hold the lock (should exceed expected operation time)
 * @param fn - The operation to execute
 * @returns The result of the operation
 * @throws IdempotencyError if the operation is already in progress
 *
 * @example
 * ```typescript
 * try {
 *   const result = await withIdempotency(
 *     `claim:${userId}:${artistId}`,
 *     30,
 *     async () => claimArtist(userId, artistId)
 *   );
 * } catch (error) {
 *   if (error instanceof IdempotencyError) {
 *     // Operation already in progress
 *   }
 * }
 * ```
 */
export async function withIdempotency<T>(
  key: string,
  ttlSeconds: number,
  fn: () => Promise<T>,
  options: IdempotencyOptions = {}
): Promise<T> {
  const acquireResult = await acquireLock(key, ttlSeconds, options);

  if (acquireResult === 'backend_unavailable') {
    throw new IdempotencyBackendUnavailableError(key);
  }

  if (acquireResult !== 'acquired') {
    throw new IdempotencyError(
      'This action is already in progress. Please wait.',
      key
    );
  }

  try {
    return await fn();
  } finally {
    await releaseLock(key, options.backendTimeoutMs);
  }
}

/**
 * Execute an operation with idempotency protection, returning a result object
 * instead of throwing on lock failure.
 *
 * Useful when you want to handle the "already in progress" case without try/catch.
 *
 * @param key - Unique key for the operation
 * @param ttlSeconds - How long to hold the lock
 * @param fn - The operation to execute
 * @returns Result object with success status and data/error
 *
 * @example
 * ```typescript
 * const result = await tryWithIdempotency(
 *   `claim:${userId}:${artistId}`,
 *   30,
 *   async () => claimArtist(userId, artistId)
 * );
 *
 * if (result.locked) {
 *   return { error: 'Operation in progress' };
 * }
 *
 * if (!result.success) {
 *   return { error: result.error };
 * }
 *
 * return result.data;
 * ```
 */
export async function tryWithIdempotency<T>(
  key: string,
  ttlSeconds: number,
  fn: () => Promise<T>,
  options: IdempotencyOptions = {}
): Promise<IdempotencyResult<T>> {
  const acquireResult = await acquireLock(key, ttlSeconds, options);

  if (acquireResult === 'backend_unavailable') {
    return {
      success: false,
      backendUnavailable: true,
      error: 'This action is temporarily unavailable. Please try again later.',
    };
  }

  if (acquireResult !== 'acquired') {
    return {
      success: false,
      locked: true,
      error: 'This action is already in progress. Please wait.',
    };
  }

  try {
    const data = await fn();
    return { success: true, data };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    };
  } finally {
    await releaseLock(key, options.backendTimeoutMs);
  }
}

// ============================================================================
// Idempotency Key Builders
// ============================================================================

/**
 * Build an idempotency key for profile claim operations.
 *
 * @param userId - The user attempting the claim
 * @param spotifyArtistId - The Spotify artist ID being claimed
 * @returns Idempotency key string
 */
export function buildClaimIdempotencyKey(
  userId: string,
  spotifyArtistId: string
): string {
  return `claim:${userId}:${spotifyArtistId}`;
}

/**
 * Build an idempotency key for data refresh operations.
 *
 * @param artistId - The internal artist ID being refreshed
 * @returns Idempotency key string
 */
export function buildRefreshIdempotencyKey(artistId: string): string {
  return `refresh:${artistId}`;
}

/**
 * Build an idempotency key for a generic operation.
 *
 * @param operation - Operation type identifier
 * @param identifiers - Array of identifiers to include in the key
 * @returns Idempotency key string
 */
export function buildIdempotencyKey(
  operation: string,
  ...identifiers: string[]
): string {
  return [operation, ...identifiers].join(':');
}
