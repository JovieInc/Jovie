/**
 * Query Timeout Utilities
 *
 * Provides configurable timeouts for database queries to prevent
 * slow queries from blocking database connections.
 *
 * Default timeouts:
 * - Dashboard queries: 8 seconds (must stay under Neon's 20s idle timeout)
 * - API queries: 5 seconds
 *
 * PostgreSQL statement_timeout:
 * - Pool-level enforced default (JOV-3775 slice 2 / JOV-8527): every new Neon
 *   pool connection applies statement_timeout (default 8s); the
 *   DB_STATEMENT_TIMEOUT_MS env var tunes it within [1s, 30s] but can never
 *   disable it (see `resolvePoolConfig` in `lib/db/client/connection.ts`).
 * - Query wrappers scope a deadline to canonical pool queries. A supplied
 *   transaction handle can also receive a tighter local statement limit.
 */

import * as Sentry from '@sentry/nextjs';
import { sql as drizzleSql } from 'drizzle-orm';
import { QueryTimeoutError, withDbDeadline } from './client/deadline';
import type { DbOrTransaction } from './client/types';

// Timeout configuration in milliseconds
export const QUERY_TIMEOUTS = {
  dashboard: 8000, // 8 seconds for dashboard queries (well under Neon idle timeout)
  api: 5000, // 5 seconds for API queries
  default: 5000, // 5 seconds default
} as const;

export type TimeoutType = keyof typeof QUERY_TIMEOUTS;

export type QueryTimeoutOptions = {
  /**
   * Apply PostgreSQL statement_timeout on this client before the query.
   * Pass a transaction handle when queries run inside `db.transaction()`.
   */
  db?: DbOrTransaction;
  /** Override the JS/PG timeout (ms). Defaults to QUERY_TIMEOUTS[type]. */
  timeoutMs?: number;
};

/**
 * Wraps a promise with a timeout
 * @param promise - The promise to wrap
 * @param ms - Timeout in milliseconds
 * @param context - Description of the operation for error messages
 * @returns The result of the promise or throws on timeout
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  context: string = 'Query'
): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout>;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new QueryTimeoutError(`${context} timed out after ${ms}ms`));
    }, ms);
  });

  try {
    const result = await Promise.race([promise, timeoutPromise]);
    clearTimeout(timeoutId!);
    return result;
  } catch (error) {
    clearTimeout(timeoutId!);
    throw error;
  }
}

export { QueryTimeoutError };

function assertPositiveTimeoutMs(timeoutMs: number): number {
  const safeMs = Math.floor(timeoutMs);
  if (!Number.isFinite(safeMs) || safeMs <= 0) {
    throw new Error(`Invalid statement_timeout ms: ${timeoutMs}`);
  }

  return safeMs;
}

/**
 * Sets the PostgreSQL statement timeout for the current transaction.
 *
 * Uses parameterized `set_config` instead of `SET statement_timeout = $1`.
 * PostgreSQL rejects bind parameters on SET, which surfaced in production as
 * "Failed query: SET statement_timeout = $1".
 *
 * Best-effort (JOV-8761): this is a guard, not a business statement. When it
 * fails — most often because an earlier statement already aborted the
 * surrounding transaction (25P02) — throwing from here surfaces in Sentry as
 * "Failed query: SELECT set_config('statement_timeout', $1, true)" and masks
 * the real first error (or fails an otherwise-fine read). Log the failure as
 * a breadcrumb and let the guarded statement report its own, more actionable
 * error.
 */
export async function setStatementTimeout(
  db: DbOrTransaction,
  timeoutMs: number
): Promise<void> {
  const safeMs = assertPositiveTimeoutMs(timeoutMs);

  try {
    await db.execute(
      drizzleSql`SELECT set_config('statement_timeout', ${String(safeMs)}, true)`
    );
  } catch (error) {
    Sentry.addBreadcrumb({
      category: 'database',
      level: 'error',
      message: `statement_timeout_guard: set_config failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
      data: { timeoutMs: safeMs },
    });
  }
}

/**
 * Helper to execute a query with a specific timeout type
 * @param queryFn - Function that executes the query
 * @param type - Type of timeout to apply
 * @param _context - Existing caller label
 */
export async function executeWithTimeout<T>(
  queryFn: () => Promise<T>,
  type: TimeoutType = 'default',
  _context: string = 'Query',
  options?: QueryTimeoutOptions
): Promise<T> {
  const timeout = assertPositiveTimeoutMs(
    options?.timeoutMs ?? QUERY_TIMEOUTS[type]
  );

  return withDbDeadline(performance.now() + timeout, async () => {
    if (options?.db) await setStatementTimeout(options.db, timeout);
    return queryFn();
  });
}

/**
 * Dashboard query wrapper with 8s timeout
 */
export async function dashboardQuery<T>(
  queryFn: () => Promise<T>,
  context: string = 'Dashboard query',
  options?: QueryTimeoutOptions
): Promise<T> {
  return executeWithTimeout(queryFn, 'dashboard', context, options);
}

/**
 * API query wrapper with 5s timeout
 */
export async function apiQuery<T>(
  queryFn: () => Promise<T>,
  context: string = 'API query',
  options?: QueryTimeoutOptions
): Promise<T> {
  return executeWithTimeout(queryFn, 'api', context, options);
}

/**
 * Checks if an error is a query timeout error
 */
export function isQueryTimeoutError(
  error: unknown
): error is QueryTimeoutError {
  let cause = error;
  for (let depth = 0; depth < 8 && cause instanceof Error; depth++) {
    if (cause instanceof QueryTimeoutError) return true;
    cause = cause.cause;
  }
  return false;
}

/**
 * Checks if an error is a PostgreSQL statement timeout error
 */
export function isPostgresTimeoutError(error: unknown): boolean {
  if (error instanceof Error) {
    // PostgreSQL statement timeout
    if (
      error.message.includes('canceling statement due to statement timeout')
    ) {
      return true;
    }
    // PostgreSQL idle-in-transaction timeout (occurs on cold starts when a
    // connection idles out before the first query, e.g. set_config)
    if (error.message.includes('idle-in-transaction timeout')) {
      return true;
    }
    // Also check error.cause for wrapped errors
    if (error.cause instanceof Error) {
      return isPostgresTimeoutError(error.cause);
    }
  }
  return false;
}
