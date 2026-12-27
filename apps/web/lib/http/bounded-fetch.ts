import {
  executeWithRetry,
  type RetryPolicy,
} from '@/lib/resilience/primitives';

export class BoundedFetchTimeoutError extends Error {
  constructor(
    message: string,
    public readonly timeoutMs: number,
    public readonly context: string
  ) {
    super(message);
    this.name = 'BoundedFetchTimeoutError';
  }
}

class BoundedFetchRetryableStatusError extends Error {
  constructor(
    public readonly response: Response,
    public readonly context: string
  ) {
    super(`${context} returned retryable status ${response.status}`);
    this.name = 'BoundedFetchRetryableStatusError';
  }
}

export interface BoundedFetchRetryOptions {
  maxRetries: number;
  baseDelayMs: number;
  /**
   * Longest wait between attempts. Without it, a Retry-After hint longer than
   * one attempt's own `timeoutMs` is not waited for: the response comes back.
   */
  maxDelayMs?: number;
  backoffMultiplier?: number;
  jitterRatio?: number;
  /**
   * When true, retry HTTP 429 even without a Retry-After header (bounded
   * exponential backoff with jitter). Default: fail closed on headerless 429.
   */
  retry429WithoutRetryAfter?: boolean;
  retryOn?: (params: { response?: Response; error?: Error }) => boolean;
}

export type BoundedFetchOptions = RequestInit & {
  timeoutMs?: number;
  context?: string;
  retry?: BoundedFetchRetryOptions;
  /**
   * Consume the body within the attempt deadline. The returned Response is
   * already consumed; callers should retain the parsed value in this callback.
   */
  consumeResponseBody?: (response: Response) => Promise<void>;
};

const DEFAULT_RETRY_AFTER_CAP_MS = 120_000;

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function isServerError(status: number): boolean {
  return status >= 500;
}

/**
 * Parse Retry-After as milliseconds until retry (delta seconds or HTTP-date).
 * Matches musicfetch / api-client conventions; caps at `maxDelayMs` when set.
 */
export function parseRetryAfterDelayMs(
  value: string | null,
  nowMs = Date.now(),
  maxDelayMs = DEFAULT_RETRY_AFTER_CAP_MS
): number | undefined {
  if (!value) return undefined;

  const trimmed = value.trim();
  if (!trimmed) return undefined;

  const seconds = Number.parseInt(trimmed, 10);
  if (!Number.isNaN(seconds)) {
    if (seconds <= 0) return undefined;
    return capDelayMs(seconds * 1000, maxDelayMs);
  }

  const dateMs = Date.parse(trimmed);
  if (Number.isNaN(dateMs)) return undefined;

  const deltaMs = dateMs - nowMs;
  if (deltaMs <= 0) return undefined;

  return capDelayMs(Math.ceil(deltaMs), maxDelayMs);
}

function capDelayMs(delayMs: number, maxDelayMs: number): number {
  if (!Number.isFinite(maxDelayMs) || maxDelayMs <= 0) {
    return delayMs;
  }
  return Math.min(delayMs, maxDelayMs);
}

function fullJitterDelayMs(
  attempt: number,
  retry: BoundedFetchRetryOptions
): number {
  const baseDelayMs = retry.baseDelayMs;
  const maxDelayMs = retry.maxDelayMs ?? Number.POSITIVE_INFINITY;
  const backoffMultiplier = retry.backoffMultiplier ?? 2;
  const exponentialCap = Math.min(
    maxDelayMs,
    baseDelayMs * Math.pow(backoffMultiplier, attempt - 1)
  );
  if (exponentialCap <= 0) return 0;
  return Math.floor(Math.random() * exponentialCap); // NOSONAR (S2245) - retry backoff jitter
}

function retryAfterOverrideDelayMs(
  attempt: number,
  retryAfterMs: number,
  retry: BoundedFetchRetryOptions
): number {
  const maxDelayMs = retry.maxDelayMs ?? Number.POSITIVE_INFINITY;
  const hinted = capDelayMs(retryAfterMs, maxDelayMs);
  const jitter = fullJitterDelayMs(attempt, retry);
  return Math.min(Math.max(jitter, hinted), maxDelayMs);
}

/**
 * A caller that sets a time limit must never sleep past it. Linear's hourly
 * rate limit asks for minutes, and sign-up once waited it out (JOV-17307).
 */
function hintOutlastsCaller(
  response: Response,
  retry: BoundedFetchRetryOptions,
  timeoutMs: number
): boolean {
  if (retry.maxDelayMs !== undefined) return false;
  const hintedMs = parseRetryAfterDelayMs(
    response.headers?.get('retry-after') ?? null
  );
  return hintedMs !== undefined && hintedMs > timeoutMs;
}

function shouldRetryHttpResponse(
  response: Response,
  retry: BoundedFetchRetryOptions,
  maxDelayMs: number
): boolean {
  const status = response.status;

  if (status === 429) {
    const hasRetryAfter =
      parseRetryAfterDelayMs(
        response.headers?.get('retry-after') ?? null,
        Date.now(),
        maxDelayMs
      ) !== undefined;
    if (!hasRetryAfter && !retry.retry429WithoutRetryAfter) {
      return false;
    }
    return true;
  }

  return status === 408 || isServerError(status);
}

function cancelResponseBody(response: Response): void {
  const cancelPromise = response.body?.cancel();
  if (cancelPromise) {
    void cancelPromise.catch(() => {});
  }
}

/**
 * Limits retries on mutating requests to transport-layer failures only.
 */
export function isRetryableTransportError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return (
    error instanceof BoundedFetchTimeoutError ||
    error.name === 'TypeError' ||
    error.name === 'FetchError' ||
    /network|fetch failed|econn|socket|dns/i.test(error.message)
  );
}

function isRetryableError(error: Error): boolean {
  if (error instanceof BoundedFetchRetryableStatusError) {
    return true;
  }

  return isRetryableTransportError(error);
}

/**
 * Edge- and Node-compatible fetch with timeout and optional retry.
 *
 * Use this in middleware/proxy paths. Server route handlers should prefer
 * `serverFetch` from `@/lib/http/server-fetch` (same behavior, server-only guard).
 */
export async function boundedFetch(
  input: RequestInfo | URL,
  options: BoundedFetchOptions = {}
): Promise<Response> {
  const {
    timeoutMs = 5000,
    context = 'External request',
    retry,
    consumeResponseBody,
    signal: externalSignal,
    ...fetchOptions
  } = options;

  const retryMaxDelayMs = retry?.maxDelayMs ?? DEFAULT_RETRY_AFTER_CAP_MS;

  const performFetch = async (): Promise<Response> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const abortFromExternalSignal = () => controller.abort();

    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', abortFromExternalSignal, {
          once: true,
        });
      }
    }

    try {
      const response = await fetch(input, {
        ...fetchOptions,
        signal: controller.signal,
      });

      if (consumeResponseBody) {
        await consumeResponseBody(response);
      }

      const shouldRetry =
        retry &&
        isRetryableStatus(response.status) &&
        !hintOutlastsCaller(response, retry, timeoutMs) &&
        shouldRetryHttpResponse(response, retry, retryMaxDelayMs) &&
        (retry.retryOn?.({ response }) ?? true);

      if (shouldRetry) {
        throw new BoundedFetchRetryableStatusError(response, context);
      }

      return response;
    } catch (error) {
      if (error instanceof BoundedFetchRetryableStatusError) {
        throw error;
      }

      if (error instanceof Error && error.name === 'AbortError') {
        throw new BoundedFetchTimeoutError(
          `${context} timed out after ${timeoutMs}ms`,
          timeoutMs,
          context
        );
      }

      throw error;
    } finally {
      clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', abortFromExternalSignal);
      }
    }
  };

  if (!retry || retry.maxRetries <= 0) {
    try {
      return await performFetch();
    } catch (error) {
      if (error instanceof BoundedFetchRetryableStatusError) {
        return error.response;
      }

      throw error;
    }
  }

  const retryAttempt = { value: 1 };

  const policy: RetryPolicy = {
    maxRetries: retry.maxRetries,
    baseDelayMs: retry.baseDelayMs,
    maxDelayMs: retry.maxDelayMs,
    backoffMultiplier: retry.backoffMultiplier,
    jitterRatio: retry.jitterRatio ?? (retry.retry429WithoutRetryAfter ? 1 : 0),
    isRetryable: error => {
      if (externalSignal?.aborted || !(error instanceof Error)) {
        return false;
      }

      if (!isRetryableError(error)) {
        return false;
      }

      if (error instanceof BoundedFetchRetryableStatusError) {
        if (!shouldRetryHttpResponse(error.response, retry, retryMaxDelayMs)) {
          return false;
        }
        return retry.retryOn?.({ response: error.response }) ?? true;
      }

      return retry.retryOn?.({ error }) ?? true;
    },
    getDelayOverrideMs: error => {
      if (!(error instanceof BoundedFetchRetryableStatusError)) {
        return undefined;
      }

      const retryAfterMs = parseRetryAfterDelayMs(
        error.response.headers?.get('retry-after') ?? null,
        Date.now(),
        retryMaxDelayMs
      );
      if (retryAfterMs === undefined) {
        return undefined;
      }

      return retryAfterOverrideDelayMs(retryAttempt.value, retryAfterMs, retry);
    },
    onRetry: ({ attempt, error }) => {
      retryAttempt.value = attempt + 1;
      if (error instanceof BoundedFetchRetryableStatusError) {
        cancelResponseBody(error.response);
      }
    },
  };

  try {
    return await executeWithRetry(performFetch, policy);
  } catch (error) {
    if (error instanceof BoundedFetchRetryableStatusError) {
      return error.response;
    }

    throw error;
  }
}
