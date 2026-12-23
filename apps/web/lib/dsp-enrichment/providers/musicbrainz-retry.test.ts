import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { mockExecute, mockLimit } = vi.hoisted(() => ({
  mockExecute: vi.fn((fn: () => Promise<unknown>) => fn()),
  mockLimit: vi.fn(),
}));

vi.mock('@/lib/rate-limit', () => ({
  musicBrainzLookupLimiter: {
    limit: mockLimit,
  },
}));

vi.mock('@/lib/dsp-enrichment/circuit-breakers', () => ({
  musicBrainzCircuitBreaker: {
    execute: mockExecute,
    getState: vi.fn(() => 'CLOSED'),
    getStats: vi.fn(() => ({
      state: 'CLOSED',
      failures: 0,
      successes: 0,
      lastFailureTime: null,
      lastStateChange: Date.now(),
      totalFailures: 0,
      totalSuccesses: 0,
      requestsInWindow: 0,
    })),
  },
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { warn: vi.fn() },
}));

import { lookupMusicBrainzByIsrc } from './musicbrainz';
import {
  MUSICBRAINZ_LATENCY_BUDGET_MS,
  MUSICBRAINZ_MIN_INTERVAL_MS,
  musicBrainzRetryWaitMs,
} from './musicbrainz-retry';

describe('MusicBrainz 503 retry budget', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockExecute.mockImplementation(fn => fn());
    mockLimit.mockResolvedValue({
      success: true,
      limit: 1,
      remaining: 1,
      reset: new Date(),
    });
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('retries a transient 503 with bounded backoff and succeeds', async () => {
    vi.useFakeTimers();
    vi.mocked(fetch)
      .mockResolvedValueOnce(Response.json({}, { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({ recordings: [{ id: 'recording' }] })
      );
    const result = lookupMusicBrainzByIsrc('USABC1234567');
    await vi.runAllTimersAsync();
    await expect(result).resolves.toEqual([{ id: 'recording' }]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('honors a Retry-After that fits the latency budget', async () => {
    vi.useFakeTimers();
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        Response.json({}, { status: 503, headers: { 'retry-after': '6' } })
      )
      .mockResolvedValueOnce(
        Response.json({ recordings: [{ id: 'recording' }] })
      );
    const result = lookupMusicBrainzByIsrc('USABC1234567');
    await vi.advanceTimersByTimeAsync(5_999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual([{ id: 'recording' }]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('does not wait past the latency budget when Retry-After is longer', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({}, { status: 503, headers: { 'retry-after': '30' } })
    );
    await expect(lookupMusicBrainzByIsrc('USABC1234567')).rejects.toMatchObject(
      { statusCode: 503 }
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps a 503 retry inside the 1 req/s budget', () => {
    expect(MUSICBRAINZ_MIN_INTERVAL_MS).toBeGreaterThanOrEqual(1_000);
    expect(MUSICBRAINZ_LATENCY_BUDGET_MS).toBe(8_000);
    expect(
      musicBrainzRetryWaitMs({ attempt: 0, elapsedMs: 0, retryAfterMs: 6_000 })
    ).toBe(6_000);
    expect(
      musicBrainzRetryWaitMs({ attempt: 0, elapsedMs: 0 })
    ).toBeGreaterThanOrEqual(MUSICBRAINZ_MIN_INTERVAL_MS);
    expect(
      musicBrainzRetryWaitMs({
        attempt: 0,
        elapsedMs: 0,
        retryAfterMs: 30_000,
      })
    ).toBeNull();
    expect(
      musicBrainzRetryWaitMs({
        attempt: 1,
        elapsedMs: 7_000,
        retryAfterMs: 2_000,
      })
    ).toBeNull();
  });
});
