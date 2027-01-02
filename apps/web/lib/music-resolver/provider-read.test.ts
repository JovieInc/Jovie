import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import * as permissions from './parity/permissions';
import { classifyDeezerError, createProviderHealth } from './provider-outcome';
import {
  createProviderReader,
  readGuardedProviderJson,
  resetProviderCachesForTests,
} from './provider-read';
import { readProviderJson } from './provider-response';

const URL_OK = 'https://provider.test/lookup?isrc=1';

function json(
  payload: unknown,
  status = 200,
  headers: Record<string, string> = {}
) {
  return Response.json(payload, { status, headers });
}

/** A fetch that only settles when its signal aborts, like a stalled socket. */
const stalled: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () =>
      reject(new DOMException('aborted', 'AbortError'))
    );
  });

describe('readGuardedProviderJson', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    resetProviderCachesForTests();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    resetProviderCachesForTests();
  });

  it('blocks feed reads before cache, quota or egress without reporting absence', async () => {
    expect(permissions.DEEZER_FEED.paidUsePermitted).toBe(false);
    const url = 'https://api.deezer.com/track/123';
    const health = createProviderHealth();
    const options = { provider: 'deezer', url, health, limiter: null };
    fetchMock.mockResolvedValueOnce(json({ id: 123 }));
    await expect(readGuardedProviderJson(options)).resolves.toMatchObject({
      status: 'ok',
    });
    const gate = vi
      .spyOn(permissions, 'deezerFeedAllowed')
      .mockReturnValue(false);
    fetchMock.mockClear();
    await expect(readGuardedProviderJson(options)).resolves.toEqual({
      status: 'upstream_error',
      httpStatus: null,
    });
    expect(health.degradedProviders()).toEqual(['deezer']);
    await expect(
      createProviderReader({ health })('https://api.deezer.com/search?q=test')
    ).resolves.toMatchObject({ status: 'upstream_error' });
    await expect(
      readProviderJson(url, new AbortController().signal)
    ).rejects.toThrow('not checked');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(gate).toHaveBeenCalledTimes(3);
  });

  it('returns the parsed body on success', async () => {
    fetchMock.mockResolvedValue(json({ results: [] }));
    const outcome = await readGuardedProviderJson({
      provider: 'apple_music',
      url: URL_OK,
      limiter: null,
    });
    expect(outcome).toEqual({ status: 'ok', value: { results: [] } });
  });

  it('applies a bounded timeout instead of occupying the route budget', async () => {
    fetchMock.mockImplementation(stalled);
    const outcome = await readGuardedProviderJson({
      provider: 'apple_music',
      url: URL_OK,
      limiter: null,
      timeoutMs: 5,
    });
    expect(outcome).toEqual({ status: 'timeout' });
  });

  it('reports the caller cancellation as aborted, not as a provider failure', async () => {
    fetchMock.mockImplementation(stalled);
    const controller = new AbortController();
    const pending = readGuardedProviderJson({
      provider: 'apple_music',
      url: URL_OK,
      limiter: null,
      cacheKey: null,
      signal: controller.signal,
      timeoutMs: 5_000,
    });
    controller.abort();
    await expect(pending).resolves.toEqual({ status: 'aborted' });
  });

  it('names the Deezer client and reports a quota body as degraded', async () => {
    fetchMock.mockResolvedValue(
      json({
        error: {
          type: 'Exception',
          message: 'Quota limit exceeded',
          code: 4,
        },
      })
    );
    const health = createProviderHealth();
    const outcome = await readGuardedProviderJson({
      provider: 'deezer',
      url: 'https://api.deezer.com/search?q=Hello&limit=8',
      limiter: null,
      cacheKey: null,
      health,
      classify: classifyDeezerError,
    });
    expect(outcome).toEqual({ status: 'rate_limited', retryAfterMs: null });
    expect(health.degradedProviders()).toEqual(['deezer']);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      headers: {
        accept: 'application/json',
        'user-agent': 'Jovie/1.0.0 (https://jov.ie)',
      },
    });
  });

  it('reports a Deezer 403 quota body as rate limited, and an HTML 403 as degraded', async () => {
    const health = createProviderHealth();
    fetchMock.mockResolvedValueOnce(
      json(
        {
          error: {
            type: 'Exception',
            message: 'Quota limit exceeded',
            code: 4,
          },
        },
        403
      )
    );
    await expect(
      readGuardedProviderJson({
        provider: 'deezer',
        url: 'https://api.deezer.com/search?q=Hello&limit=8',
        limiter: null,
        cacheKey: null,
        health,
      })
    ).resolves.toEqual({ status: 'rate_limited', retryAfterMs: null });

    fetchMock.mockResolvedValueOnce(
      new Response('<html>Access Denied</html>', {
        status: 403,
        headers: { 'content-type': 'text/html' },
      })
    );
    await expect(
      readGuardedProviderJson({
        provider: 'deezer',
        url: 'https://api.deezer.com/search?q=Hello&limit=8',
        limiter: null,
        cacheKey: null,
        health,
      })
    ).resolves.toEqual({ status: 'upstream_error', httpStatus: 403 });
    expect(health.degraded()).toBe(true);
  });

  it('classifies a Deezer search quota without a caller-supplied classifier', async () => {
    fetchMock.mockResolvedValue(
      json({
        error: { type: 'Exception', message: 'Quota limit exceeded', code: 4 },
      })
    );
    const health = createProviderHealth();
    const read = createProviderReader({ health });
    await expect(
      read('https://api.deezer.com/search?q=Hello&limit=8')
    ).resolves.toEqual({ status: 'rate_limited', retryAfterMs: null });
    expect(health.statuses().deezer).toBe('rate_limited');
  });

  it('surfaces Retry-After on a 429', async () => {
    fetchMock.mockResolvedValue(json({}, 429, { 'retry-after': '12' }));
    const outcome = await readGuardedProviderJson({
      provider: 'deezer',
      url: URL_OK,
      limiter: null,
      now: () => 0,
    });
    expect(outcome).toEqual({ status: 'rate_limited', retryAfterMs: 12_000 });
  });

  it('keeps a 5xx an upstream error, never an absence', async () => {
    fetchMock.mockResolvedValue(json({}, 503));
    const outcome = await readGuardedProviderJson({
      provider: 'deezer',
      url: URL_OK,
      limiter: null,
    });
    expect(outcome).toEqual({ status: 'upstream_error', httpStatus: 503 });
  });

  it('distinguishes a 404 from a failure', async () => {
    fetchMock.mockResolvedValue(json({}, 404));
    const outcome = await readGuardedProviderJson({
      provider: 'deezer',
      url: URL_OK,
      limiter: null,
    });
    expect(outcome).toEqual({ status: 'not_found' });
  });

  it('classifies a network rejection as an upstream error', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    const outcome = await readGuardedProviderJson({
      provider: 'deezer',
      url: URL_OK,
      limiter: null,
    });
    expect(outcome).toEqual({ status: 'upstream_error', httpStatus: null });
  });

  it('refuses to call upstream when the egress budget is exhausted', async () => {
    const limiter = {
      limit: vi.fn(async () => ({
        success: false,
        reset: new Date(60_000),
      })),
    };
    const outcome = await readGuardedProviderJson({
      provider: 'apple_music',
      url: URL_OK,
      limiter,
      now: () => 0,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(outcome).toEqual({ status: 'rate_limited', retryAfterMs: 60_000 });
  });

  it('treats a degraded or unavailable limiter as advisory', async () => {
    const decisions = [
      { success: false, degraded: true },
      { success: false, unavailable: true },
    ];
    for (const [index, decision] of decisions.entries()) {
      fetchMock.mockResolvedValue(json({ results: [] }));
      const outcome = await readGuardedProviderJson({
        provider: 'apple_music',
        url: `${URL_OK}&variant=${index}`,
        limiter: { limit: async () => decision },
      });
      expect(outcome.status).toBe('ok');
    }
  });

  it('fails open when the limiter itself throws', async () => {
    fetchMock.mockResolvedValue(json({ results: [] }));
    const outcome = await readGuardedProviderJson({
      provider: 'apple_music',
      url: URL_OK,
      limiter: {
        limit: async () => {
          throw new Error('redis down');
        },
      },
    });
    expect(outcome.status).toBe('ok');
  });

  it('coalesces concurrent identical reads into one upstream call', async () => {
    fetchMock.mockResolvedValue(json({ results: [] }));
    const options = { provider: 'deezer', url: URL_OK, limiter: null };
    await Promise.all([
      readGuardedProviderJson(options),
      readGuardedProviderJson(options),
      readGuardedProviderJson(options),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('replays a cached answer and bypasses the cache when asked', async () => {
    fetchMock.mockResolvedValue(json({ results: [] }));
    await readGuardedProviderJson({
      provider: 'deezer',
      url: URL_OK,
      limiter: null,
    });
    await readGuardedProviderJson({
      provider: 'deezer',
      url: URL_OK,
      limiter: null,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await readGuardedProviderJson({
      provider: 'deezer',
      url: URL_OK,
      limiter: null,
      cacheKey: null,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('records each answer on the health ledger', async () => {
    const health = createProviderHealth();
    fetchMock.mockResolvedValue(json({}, 429));
    await readGuardedProviderJson({
      provider: 'apple_music',
      url: URL_OK,
      limiter: null,
      health,
    });
    expect(health.statuses()).toEqual({ apple_music: 'rate_limited' });
    expect(health.degraded()).toBe(true);
  });

  it('does not replay a rate limit from the cache', async () => {
    const health = createProviderHealth();
    fetchMock.mockResolvedValue(json({}, 429));
    const options = {
      provider: 'apple_music' as const,
      url: URL_OK,
      limiter: null,
      health,
    };
    await readGuardedProviderJson(options);
    await readGuardedProviderJson(options);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('is a no-op cache path that still classifies malformed JSON', async () => {
    fetchMock.mockResolvedValue(
      new Response('not json', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    const outcome = await readGuardedProviderJson({
      provider: 'deezer',
      url: URL_OK,
      limiter: null,
    });
    expect(outcome).toEqual({ status: 'upstream_error', httpStatus: 200 });
  });
});

describe('provider cache policy', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    resetProviderCachesForTests();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetProviderCachesForTests();
  });

  it('replays a positive answer until its TTL elapses', async () => {
    let clock = 0;
    fetchMock.mockResolvedValue(json({ results: [] }));
    const options = {
      provider: 'deezer',
      url: URL_OK,
      limiter: null,
      now: () => clock,
    };
    await readGuardedProviderJson(options);
    clock = 9 * 60_000;
    await readGuardedProviderJson(options);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    clock = 11 * 60_000;
    await readGuardedProviderJson(options);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('replays a verified absence for the shorter negative TTL', async () => {
    let clock = 0;
    fetchMock.mockResolvedValue(json({}, 404));
    const options = {
      provider: 'deezer',
      url: URL_OK,
      limiter: null,
      now: () => clock,
    };
    await readGuardedProviderJson(options);
    clock = 30_000;
    await readGuardedProviderJson(options);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    clock = 61_000;
    await readGuardedProviderJson(options);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stays bounded instead of growing with distinct URLs', async () => {
    fetchMock.mockImplementation(async () => json({ results: [] }));
    for (let index = 0; index < 600; index += 1) {
      await readGuardedProviderJson({
        provider: 'deezer',
        url: `${URL_OK}&n=${index}`,
        limiter: null,
      });
    }
    // Re-reading the oldest entry must go upstream again: it was evicted.
    const before = fetchMock.mock.calls.length;
    await readGuardedProviderJson({
      provider: 'deezer',
      url: `${URL_OK}&n=0`,
      limiter: null,
    });
    expect(fetchMock.mock.calls.length).toBe(before + 1);
  });

  it('lets a waiter abort without cancelling the shared load', async () => {
    let release: (value: Response) => void = () => {};
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise<Response>((resolve, reject) => {
          release = resolve;
          init?.signal?.addEventListener('abort', () =>
            reject(new Error('socket aborted'))
          );
        })
    );
    const controller = new AbortController();
    const waiting = readGuardedProviderJson({
      provider: 'deezer',
      url: URL_OK,
      limiter: null,
      signal: controller.signal,
    });
    controller.abort();
    await expect(waiting).resolves.toEqual({ status: 'aborted' });

    // The shared load is still running: releasing it must not be lost.
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    release(json({ results: [] }));
    await expect(
      readGuardedProviderJson({
        provider: 'deezer',
        url: URL_OK,
        limiter: null,
      })
    ).resolves.toEqual({ status: 'ok', value: { results: [] } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('starts empty after a reset', async () => {
    fetchMock.mockResolvedValue(json({ results: [] }));
    const options = { provider: 'deezer', url: URL_OK, limiter: null };
    await readGuardedProviderJson(options);
    resetProviderCachesForTests();
    await readGuardedProviderJson(options);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
