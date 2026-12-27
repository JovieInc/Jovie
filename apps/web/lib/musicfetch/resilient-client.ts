import 'server-only';

import crypto from 'node:crypto';
import { musicfetchCircuitBreaker } from '@/lib/discography/musicfetch-circuit-breaker';
import { env } from '@/lib/env-server';
import {
  musicfetchDormantReason,
  musicfetchNetworkAllowed,
  musicfetchRemediation,
  noteMusicfetchHttpStatus,
  noteMusicfetchMissingToken,
} from '@/lib/music-resolver/musicfetch-gate';
import { reserveMusicfetchBudget } from '@/lib/musicfetch/budget-guard';
import { countExpectedState } from '@/lib/observability/expected-state';
import { createRateLimiter } from '@/lib/rate-limit/rate-limiter';
import { getRedis } from '@/lib/redis';
import { logger } from '@/lib/utils/logger';
import {
  MusicfetchRequestError,
  MusicfetchVendorUnavailableError,
} from './errors';

const MUSICFETCH_API_BASE = 'https://api.musicfetch.io';
const MAX_RETRY_ATTEMPTS = 3;
const DEDUP_LOCK_TTL_SECONDS = 20;
const DEDUP_RESULT_TTL_SECONDS = 20;
const DEDUP_LOCK_TTL_MS = DEDUP_LOCK_TTL_SECONDS * 1000;
/**
 * Cross-instance wait. The steps cover the full 20s lock lease (the previous
 * 15.5s sum fetched again while the owner still held the lock). A missing
 * lock ends the wait immediately.
 */
const DEDUP_WAIT_BACKOFF_MS = [500, 1000, 2000, 4000, 8000, 500, 4000] as const;

const requestRateLimiter = createRateLimiter({
  name: 'musicfetch',
  limit: 6,
  window: '1 m',
  prefix: 'rl:musicfetch',
  analytics: false,
  algorithm: 'sliding-window',
  trafficClass: 'internal',
});

const inFlightRequests = new Map<string, Promise<unknown>>();

function noteMusicfetchVendorUnavailable(): void {
  // forceOpen no-ops while OPEN, so the info breadcrumb fires once per window.
  musicfetchCircuitBreaker.forceOpen({ notify: false });
}

interface MusicfetchRequestOptions {
  timeoutMs: number;
  signal?: AbortSignal;
}

interface MusicfetchErrorBody {
  error?: {
    message?: string;
    status?: number;
  };
  message?: string;
  messages?: Array<{
    message?: string;
  }>;
}

function parseRetryAfterSeconds(value: string | null): number | undefined {
  if (!value) return undefined;

  const seconds = Number.parseInt(value, 10);
  if (!Number.isNaN(seconds) && seconds > 0) return seconds;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;

  const deltaMs = date.getTime() - Date.now();
  if (deltaMs <= 0) return undefined;

  return Math.ceil(deltaMs / 1000);
}

function backoffMs(attempt: number, retryAfterSeconds?: number): number {
  const base = retryAfterSeconds
    ? retryAfterSeconds * 1000
    : 400 * 2 ** attempt;
  const jitter = Math.floor(Math.random() * 250); // NOSONAR (S2245) - Non-security use: retry backoff jitter to prevent thundering herd
  return base + jitter;
}

// Intentional setTimeout-based delay for retry backoff and rate-limit compliance.
// Delays are bounded (max ~5s total across retries) and required to respect
// third-party API rate limits. Safe in serverless — well within execution limits.
async function delay(ms: number): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, ms));
}

async function withRedisDedup<T>(
  dedupKey: string,
  request: () => Promise<T>
): Promise<T> {
  const redis = getRedis();
  if (!redis) return request();

  const lockKey = `musicfetch:lock:${dedupKey}`;
  const resultKey = `musicfetch:result:${dedupKey}`;

  const cached = await redis.get<string>(resultKey);
  if (cached) {
    // Guard against double-parse: some Redis clients (e.g. Upstash REST)
    // auto-deserialize JSON strings, returning an object instead of a string.
    return (typeof cached === 'string' ? JSON.parse(cached) : cached) as T;
  }

  const owner = crypto.randomUUID();
  const acquired = await redis.set(lockKey, owner, {
    nx: true,
    ex: DEDUP_LOCK_TTL_SECONDS,
  });

  if (acquired === 'OK') {
    try {
      const response = await request();
      await redis.set(resultKey, JSON.stringify(response), {
        ex: DEDUP_RESULT_TTL_SECONDS,
      });
      return response;
    } finally {
      const currentOwner = await redis.get<string>(lockKey);
      if (currentOwner === owner) {
        await redis.del(lockKey);
      }
    }
  }

  let waitedMs = 0;
  for (const waitMs of DEDUP_WAIT_BACKOFF_MS) {
    const slice = Math.min(waitMs, DEDUP_LOCK_TTL_MS - waitedMs);
    if (slice <= 0) break;
    await delay(slice);
    waitedMs += slice;
    const result = await readDedupedResult<T>(redis, resultKey);
    if (result !== undefined) return result;
    const lock = await redis.get<string>(lockKey);
    if (!lock) return request();
  }

  const late = await readDedupedResult<T>(redis, resultKey);
  if (late !== undefined) return late;
  const lock = await redis.get<string>(lockKey);
  if (lock) {
    throw new MusicfetchRequestError(
      'MusicFetch dedup lease still held after the wait'
    );
  }

  logger.warn('MusicFetch dedup wait timed out, issuing direct request', {
    dedupKey,
  });
  return request();
}

async function readDedupedResult<T>(
  redis: NonNullable<ReturnType<typeof getRedis>>,
  resultKey: string
): Promise<T | undefined> {
  const cached = await redis.get<string>(resultKey);
  if (!cached) return undefined;
  return (typeof cached === 'string' ? JSON.parse(cached) : cached) as T;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function wrapUnknownError(error: unknown): MusicfetchRequestError {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return new MusicfetchRequestError('MusicFetch request timed out');
  }
  return new MusicfetchRequestError(
    error instanceof Error ? error.message : 'MusicFetch request failed'
  );
}

function extractMusicfetchErrorDetail(bodyText: string): string | undefined {
  const trimmed = bodyText.trim();
  if (!trimmed) return undefined;

  try {
    const parsed = JSON.parse(trimmed) as MusicfetchErrorBody;
    const detail =
      parsed.error?.message ??
      parsed.message ??
      parsed.messages?.find(message => typeof message.message === 'string')
        ?.message;
    return detail?.trim() || trimmed.slice(0, 500);
  } catch {
    return trimmed.slice(0, 500);
  }
}

async function handleHttpResponse<T>(
  response: Response,
  attempt: number
): Promise<{ result: T } | { shouldRetry: true }> {
  if (response.ok) {
    return { result: (await response.json()) as T };
  }

  if (response.status === 401 || response.status === 403) {
    const errorBody = await response.text().catch(() => '');
    const details = extractMusicfetchErrorDetail(errorBody);
    noteMusicfetchHttpStatus(response.status, details);
    noteMusicfetchVendorUnavailable();
    throw new MusicfetchVendorUnavailableError(
      details
        ? `MusicFetch vendor unavailable: ${details}`
        : 'MusicFetch vendor unavailable',
      response.status,
      details
    );
  }

  const retryAfterSeconds = parseRetryAfterSeconds(
    response.headers.get('retry-after')
  );

  if (isRetryableStatus(response.status) && attempt < MAX_RETRY_ATTEMPTS - 1) {
    await delay(backoffMs(attempt, retryAfterSeconds));
    return { shouldRetry: true };
  }

  const errorBody = await response.text().catch(() => '');
  const details = extractMusicfetchErrorDetail(errorBody);
  noteMusicfetchHttpStatus(response.status, details);

  throw new MusicfetchRequestError(
    details
      ? `MusicFetch API error: ${response.status} - ${details}`
      : `MusicFetch API error: ${response.status}`,
    response.status,
    retryAfterSeconds,
    details
  );
}

async function requestWithRetries<T>(
  endpoint: string,
  params: URLSearchParams,
  options: MusicfetchRequestOptions
): Promise<T> {
  const dormant = musicfetchDormantReason();
  if (dormant) {
    const remediation = musicfetchRemediation(dormant);
    throw new MusicfetchVendorUnavailableError(
      `MusicFetch dormant ${remediation.fingerprint} ${remediation.issue}`,
      401,
      remediation.fingerprint
    );
  }
  if (!musicfetchNetworkAllowed()) {
    countExpectedState('musicfetch.disabled');
    throw Object.assign(
      new MusicfetchVendorUnavailableError(
        'MusicFetch vendor fallback is disabled'
      ),
      { code: 'MUSICFETCH_DISABLED' }
    );
  }
  const token = env.MUSICFETCH_API_TOKEN;
  if (!token) {
    const remediation = noteMusicfetchMissingToken();
    throw new MusicfetchRequestError(
      `MusicFetch API token is not configured (${remediation.fingerprint} ${remediation.issue})`
    );
  }
  if (!musicfetchCircuitBreaker.canExecute()) {
    throw new MusicfetchVendorUnavailableError('MusicFetch vendor unavailable');
  }

  const query = params.toString();
  const url = `${MUSICFETCH_API_BASE}${endpoint}?${query}`;

  for (let attempt = 0; attempt < MAX_RETRY_ATTEMPTS; attempt += 1) {
    const rateLimit = await requestRateLimiter.limit('global');
    if (!rateLimit.success) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((rateLimit.reset.getTime() - Date.now()) / 1000)
      );
      throw new MusicfetchRequestError(
        'MusicFetch local/global rate limit exceeded',
        429,
        retryAfterSeconds
      );
    }

    await reserveMusicfetchBudget();

    const timeoutController = new AbortController();
    const timeoutId = setTimeout(
      () => timeoutController.abort(),
      options.timeoutMs
    );

    let fetchSignal: AbortSignal;
    if (options.signal) {
      // Combine caller-provided signal (for unmount/navigation cancellation) with internal timeout.
      // AbortSignal.any is available on Node 22.13+ (repo requirement).
      fetchSignal = AbortSignal.any([options.signal, timeoutController.signal]);
    } else {
      fetchSignal = timeoutController.signal;
    }

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'x-token': token,
          Accept: 'application/json',
        },
        signal: fetchSignal,
      });

      const handled = await handleHttpResponse<T>(response, attempt);
      if ('shouldRetry' in handled) continue;
      return handled.result;
    } catch (error) {
      if (error instanceof MusicfetchRequestError) throw error;

      // Do not retry on abort (caller cancellation via signal or internal timeout).
      // Fail fast so navigation/unmount does not waste retries/backoff.
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw wrapUnknownError(error);
      }

      if (attempt < MAX_RETRY_ATTEMPTS - 1) {
        await delay(backoffMs(attempt));
        continue;
      }

      throw wrapUnknownError(error);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  throw new MusicfetchRequestError('MusicFetch request failed after retries');
}

export {
  isMusicfetchInvalidServicesError,
  isMusicfetchVendorUnavailable,
  MusicfetchBudgetExceededError,
  MusicfetchRequestError,
  MusicfetchVendorUnavailableError,
} from './errors';

export async function musicfetchRequest<T>(
  endpoint: string,
  params: URLSearchParams,
  options: MusicfetchRequestOptions
): Promise<T> {
  const dedupKey = crypto
    .createHash('sha256')
    .update(`${endpoint}?${params.toString()}`)
    .digest('hex');

  const inFlight = inFlightRequests.get(dedupKey) as Promise<T> | undefined;
  if (inFlight) {
    return inFlight;
  }

  const requestPromise = withRedisDedup(dedupKey, () =>
    requestWithRetries<T>(endpoint, params, options)
  ).finally(() => {
    inFlightRequests.delete(dedupKey);
  });

  inFlightRequests.set(dedupKey, requestPromise);
  return requestPromise;
}
