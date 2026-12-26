import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  classifyDeezerError,
  createProviderHealth,
  isCacheable,
  outcomeFromError,
  outcomeFromHttp,
  parseRetryAfter,
  providerValue,
  retryAfterFromError,
} from './provider-outcome';

describe('parseRetryAfter', () => {
  it('reads delta-seconds', () => {
    expect(parseRetryAfter('120', 0)).toBe(120_000);
  });

  it('reads an HTTP date relative to now', () => {
    const now = Date.parse('2026-12-08T00:00:00Z');
    expect(parseRetryAfter('Tue, 08 Dec 2026 00:00:30 GMT', now)).toBe(30_000);
  });

  it('treats a past date as no wait and clamps a far future one', () => {
    const now = Date.parse('2026-12-08T00:00:00Z');
    expect(parseRetryAfter('Mon, 07 Dec 2026 00:00:00 GMT', now)).toBe(0);
    expect(parseRetryAfter('36000', now)).toBe(15 * 60_000);
  });

  it('ignores a missing or unparseable header', () => {
    expect(parseRetryAfter(null, 0)).toBeNull();
    expect(parseRetryAfter('  ', 0)).toBeNull();
    expect(parseRetryAfter('soon-ish', 0)).toBeNull();
  });
});

describe('classifyDeezerError', () => {
  it('reads the published quota envelope as a rate limit', () => {
    expect(
      classifyDeezerError({
        error: {
          type: 'Exception',
          message: 'Quota limit exceeded',
          code: 4,
        },
      })
    ).toEqual({ status: 'rate_limited', retryAfterMs: null });
  });

  it('does not treat an empty search as a quota', () => {
    expect(classifyDeezerError({ data: [] })).toBeNull();
  });
});

describe('outcomeFromHttp', () => {
  const ok = { ok: true, status: 200 };

  it('keeps a readable body unclassified', () => {
    expect(outcomeFromHttp(ok, null, 0)).toBeNull();
  });

  it('treats 404 and 410 as verified absence', () => {
    expect(outcomeFromHttp({ ok: false, status: 404 }, null, 0)).toEqual({
      status: 'not_found',
    });
    expect(outcomeFromHttp({ ok: false, status: 410 }, null, 0)).toEqual({
      status: 'not_found',
    });
  });

  it('never reports a rate limit as absence', () => {
    expect(outcomeFromHttp({ ok: false, status: 429 }, '30', 0)).toEqual({
      status: 'rate_limited',
      retryAfterMs: 30_000,
    });
  });

  it('never reports an outage as absence', () => {
    expect(outcomeFromHttp({ ok: false, status: 503 }, null, 0)).toEqual({
      status: 'upstream_error',
      httpStatus: 503,
    });
  });
});

describe('outcomeFromError', () => {
  it('separates a timeout from a caller cancellation', () => {
    expect(
      outcomeFromError(new Error('aborted'), { timedOut: true, aborted: false })
    ).toEqual({ status: 'timeout' });
    expect(
      outcomeFromError(new Error('aborted'), { timedOut: true, aborted: true })
    ).toEqual({ status: 'aborted' });
  });

  it('carries an HTTP status off the error when a client attached one', () => {
    const error = Object.assign(new Error('boom'), { status: 502 });
    expect(
      outcomeFromError(error, { timedOut: false, aborted: false })
    ).toEqual({ status: 'upstream_error', httpStatus: 502 });
  });

  it('classifies a plain network failure as an upstream error', () => {
    expect(
      outcomeFromError(new TypeError('fetch failed'), {
        timedOut: false,
        aborted: false,
      })
    ).toEqual({ status: 'upstream_error', httpStatus: null });
  });
});

describe('retryAfterFromError', () => {
  it('converts parsed seconds and clamps', () => {
    expect(retryAfterFromError({ retryAfter: 2 })).toBe(2_000);
    expect(retryAfterFromError({ retryAfter: 99_999 })).toBe(15 * 60_000);
  });

  it('ignores an error without a usable hint', () => {
    expect(retryAfterFromError(new Error('x'))).toBeNull();
    expect(retryAfterFromError({ retryAfter: 'nope' })).toBeNull();
    expect(retryAfterFromError({ retryAfter: 0 })).toBeNull();
  });
});

describe('outcome helpers', () => {
  it('replays only a positive answer or a verified absence', () => {
    expect(isCacheable({ status: 'not_found' })).toBe(true);
    expect(isCacheable({ status: 'rate_limited', retryAfterMs: null })).toBe(
      false
    );
    expect(isCacheable({ status: 'ok', value: 1 })).toBe(true);
  });

  it('returns the value only for an ok outcome', () => {
    expect(providerValue({ status: 'ok', value: 'track' })).toBe('track');
    expect(providerValue({ status: 'not_found' })).toBeNull();
  });
});

describe('provider health ledger', () => {
  it('reports a degraded provider when any leg failed', () => {
    const health = createProviderHealth();
    health.record('apple_music', { status: 'not_found' });
    health.record('deezer', { status: 'rate_limited', retryAfterMs: 1000 });

    expect(health.degraded()).toBe(true);
    expect(health.degradedProviders()).toEqual(['deezer']);
    expect(health.statuses()).toEqual({
      apple_music: 'not_found',
      deezer: 'rate_limited',
    });
  });

  it('keeps the worst state per provider so a later success cannot mask it', () => {
    const health = createProviderHealth();
    health.record('deezer', { status: 'rate_limited', retryAfterMs: null });
    health.record('deezer', { status: 'ok', value: [] });
    expect(health.statuses().deezer).toBe('rate_limited');
  });

  it('does not blame a provider for a caller cancellation', () => {
    const health = createProviderHealth();
    health.record('deezer', { status: 'aborted' });
    expect(health.degraded()).toBe(false);
    expect(health.statuses()).toEqual({});
  });

  it('stays undegraded when every provider answered honestly', () => {
    const health = createProviderHealth();
    health.record('apple_music', { status: 'not_found' });
    health.record('spotify', { status: 'ok', value: {} });
    health.record('deezer', { status: 'skipped' });
    expect(health.degraded()).toBe(false);
  });
});
