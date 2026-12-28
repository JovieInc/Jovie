import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BoundedFetchTimeoutError,
  boundedFetch,
  isRetryableTransportError,
  parseRetryAfterDelayMs,
} from '@/lib/http/bounded-fetch';

describe('parseRetryAfterDelayMs', () => {
  const nowMs = Date.UTC(2026, 5, 1, 12, 0, 0);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(nowMs);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('parses delta-seconds Retry-After', () => {
    expect(parseRetryAfterDelayMs('30', nowMs)).toBe(30_000);
  });

  it('parses HTTP-date Retry-After', () => {
    const date = new Date(nowMs + 45_000).toUTCString();
    expect(parseRetryAfterDelayMs(date, nowMs)).toBe(45_000);
  });

  it('caps Retry-After delay at maxDelayMs', () => {
    expect(parseRetryAfterDelayMs('300', nowMs, 60_000)).toBe(60_000);
  });

  it('returns undefined for invalid or non-positive values', () => {
    expect(parseRetryAfterDelayMs(null, nowMs)).toBeUndefined();
    expect(parseRetryAfterDelayMs('0', nowMs)).toBeUndefined();
    expect(parseRetryAfterDelayMs('not-a-date', nowMs)).toBeUndefined();
  });
});

describe('boundedFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('throws BoundedFetchTimeoutError when the request exceeds timeoutMs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          });
        });
      })
    );

    await expect(
      boundedFetch('https://example.com/timeout', {
        timeoutMs: 10,
        context: 'Timeout test',
      })
    ).rejects.toEqual(expect.any(BoundedFetchTimeoutError));
  });

  it('retries retryable HTTP responses and returns the eventual success response', async () => {
    const cancel = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        status: 503,
        headers: new Headers(),
        body: {
          cancel,
        },
      } as Response)
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));

    vi.stubGlobal('fetch', fetchMock);

    const response = await boundedFetch('https://example.com/retry', {
      context: 'Retryable status test',
      retry: {
        maxRetries: 1,
        baseDelayMs: 0,
      },
    });

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('fails closed on HTTP 429 when Retry-After is missing', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('slow down', { status: 429 }));

    vi.stubGlobal('fetch', fetchMock);

    const response = await boundedFetch('https://example.com/rate-limit', {
      context: 'Rate limit test',
      retry: {
        maxRetries: 2,
        baseDelayMs: 0,
      },
    });

    expect(response.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('honors numeric Retry-After before retrying HTTP 429', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('slow down', {
          status: 429,
          headers: { 'Retry-After': '2' },
        })
      )
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));

    vi.stubGlobal('fetch', fetchMock);

    const pending = boundedFetch('https://example.com/rate-limit-retry', {
      context: 'Retry-After numeric test',
      retry: {
        maxRetries: 1,
        baseDelayMs: 100,
        maxDelayMs: 10_000,
      },
    });

    await vi.advanceTimersByTimeAsync(1_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    const response = await pending;

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns the response instead of sleeping past its own time limit', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('slow down', {
        status: 429,
        headers: { 'Retry-After': '60' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    let status: number | null = null;
    void boundedFetch('https://example.com/rate-limit-hour', {
      context: 'Retry-After longer than the caller waits',
      timeoutMs: 10_000,
      retry: { maxRetries: 1, baseDelayMs: 250 },
    }).then(response => {
      status = response.status;
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('honors HTTP-date Retry-After before retrying HTTP 429', async () => {
    vi.useFakeTimers();
    const nowMs = Date.now();
    const retryAt = new Date(nowMs + 1_500).toUTCString();
    const expectedDelayMs = parseRetryAfterDelayMs(retryAt, nowMs)!;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('slow down', {
          status: 429,
          headers: { 'Retry-After': retryAt },
        })
      )
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));

    vi.stubGlobal('fetch', fetchMock);

    const pending = boundedFetch('https://example.com/rate-limit-date', {
      context: 'Retry-After date test',
      retry: {
        maxRetries: 1,
        baseDelayMs: 50,
      },
    });

    await vi.advanceTimersByTimeAsync(expectedDelayMs - 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    const response = await pending;
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries HTTP 429 without Retry-After when explicitly opted in', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('slow down', { status: 429 }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));

    vi.stubGlobal('fetch', fetchMock);

    const response = await boundedFetch(
      'https://example.com/rate-limit-opt-in',
      {
        context: 'Opt-in 429 retry',
        retry: {
          maxRetries: 1,
          baseDelayMs: 0,
          retry429WithoutRetryAfter: true,
        },
      }
    );

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('identifies timeout and network failures as transport-retryable', () => {
    expect(
      isRetryableTransportError(
        new BoundedFetchTimeoutError('timed out', 1000, 'Timeout test')
      )
    ).toBe(true);
    expect(isRetryableTransportError(new TypeError('fetch failed'))).toBe(true);
    expect(isRetryableTransportError(new Error('HTTP 503'))).toBe(false);
  });
});
