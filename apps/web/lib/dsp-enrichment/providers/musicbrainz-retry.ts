import { CallerCancellationError } from '@/lib/resilience/caller-cancellation';

const MAX_RETRY_DELAY_MS = 5000;
/** MusicBrainz allows one request per second; stay just past that window. */
export const MUSICBRAINZ_MIN_INTERVAL_MS = 1_100;
/**
 * One lookup, including 503 retries. Matches the smart-link source budget
 * so a throttle wait cannot outlive the request that asked for the link.
 */
export const MUSICBRAINZ_LATENCY_BUDGET_MS = 8_000;
/**
 * One ISRC url-rel read. A cold MusicBrainz response with relations took
 * longer than the shared 8s budget and the 10s request timeout, and the
 * resolver treated that abort as an empty link list. Stay inside the public
 * resolve provider budget (45s) so a slow answer can still land.
 */
export const MUSICBRAINZ_URL_REL_BUDGET_MS = 30_000;
export const MUSICBRAINZ_URL_REL_TIMEOUT_MS = 25_000;

export class MusicBrainzError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
    public readonly errorCode?: string,
    public readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = 'MusicBrainzError';
  }
}

const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_BASE_DELAY_MS = 1500;

function isNonRetryableError(error: unknown): boolean {
  if (error instanceof CallerCancellationError) return true;
  if (error instanceof MusicBrainzError) {
    return (
      (error.statusCode !== undefined &&
        error.statusCode >= 400 &&
        error.statusCode < 500 &&
        error.statusCode !== 408) ||
      error.errorCode === 'INVALID_RESPONSE' ||
      error.errorCode === 'RESPONSE_TOO_LARGE'
    );
  }
  return false;
}

function calculateBackoffDelay(attempt: number, baseDelayMs: number): number {
  const jitter =
    (crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * 0.3 + 0.85;
  return baseDelayMs * Math.pow(2, attempt) * jitter;
}

/**
 * How long to wait after a MusicBrainz 503 before trying again.
 * Honors Retry-After and the 1 req/s limit, but only when that wait still
 * fits in the caller's latency budget. Null means another attempt would
 * miss the budget, so the caller fails instead of ignoring the server's ask.
 */
export function musicBrainzRetryWaitMs(input: {
  attempt: number;
  retryAfterMs?: number;
  elapsedMs: number;
  budgetMs?: number;
}): number | null {
  const budget = input.budgetMs ?? MUSICBRAINZ_LATENCY_BUDGET_MS;
  const remaining = budget - input.elapsedMs;
  if (remaining < MUSICBRAINZ_MIN_INTERVAL_MS) return null;
  const backoff = Math.min(5_000, 1_000 * 2 ** Math.max(0, input.attempt));
  const asked =
    typeof input.retryAfterMs === 'number' &&
    Number.isFinite(input.retryAfterMs) &&
    input.retryAfterMs > 0
      ? input.retryAfterMs
      : 0;
  const wait = Math.max(MUSICBRAINZ_MIN_INTERVAL_MS, backoff, asked);
  if (wait > remaining) return null;
  return wait;
}

/** One MusicBrainz lookup stays inside the same budget as the other sources. */
export function musicBrainzBudget(
  caller?: AbortSignal,
  budgetMs = MUSICBRAINZ_LATENCY_BUDGET_MS
): AbortSignal {
  const timeout = AbortSignal.timeout(budgetMs);
  return caller ? AbortSignal.any([caller, timeout]) : timeout;
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  signal?: AbortSignal,
  maxRetries = DEFAULT_MAX_RETRIES,
  baseDelayMs = DEFAULT_BASE_DELAY_MS
): Promise<T> {
  let lastError: Error | null = null;
  const started = Date.now();
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      if (signal?.aborted) throw new CallerCancellationError();
      return await fn();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (isNonRetryableError(error)) throw error;
      if (attempt >= maxRetries) throw lastError;
      // A 503 is MusicBrainz asking us to wait. Honor Retry-After when it
      // fits in the latency budget; a longer ask fails closed rather than
      // hammering the free service or hanging the request.
      if (error instanceof MusicBrainzError && error.statusCode === 503) {
        const wait = musicBrainzRetryWaitMs({
          attempt,
          retryAfterMs: error.retryAfterMs,
          elapsedMs: Date.now() - started,
        });
        if (wait === null) throw lastError;
        await waitForMusicBrainz(wait, signal);
        continue;
      }
      // Other transient failures stay on the short backoff. A cooldown longer
      // than one request belongs to durable scheduling, not this wait.
      const delayMs = Math.max(
        calculateBackoffDelay(attempt, baseDelayMs),
        error instanceof MusicBrainzError ? (error.retryAfterMs ?? 0) : 0
      );
      if (delayMs > MAX_RETRY_DELAY_MS) throw lastError;
      await waitForMusicBrainz(delayMs, signal);
    }
  }
  throw lastError ?? new Error('Unknown retry failure');
}

export function waitForMusicBrainz(
  delayMs: number,
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) return Promise.reject(new CallerCancellationError());
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      reject(new CallerCancellationError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, delayMs);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

export function retryAfterMs(response: Response): number | undefined {
  const value = response.headers.get('retry-after')?.trim();
  if (!value) return undefined;
  const delay = /^\d+$/.test(value)
    ? Number(value) * 1000
    : /^[A-Za-z]{3},/.test(value)
      ? Date.parse(value) - Date.now()
      : NaN;
  return Number.isFinite(delay) && delay >= 0 ? delay : undefined;
}
