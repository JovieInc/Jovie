import { describe, expect, it } from 'vitest';
import {
  type FetchImplementation,
  fetchOpenApi,
  parseRetryAfterSeconds,
} from './client.js';
import { createFetch } from './fixtures/stub-fetch.js';

describe('HTTP retry boundaries', () => {
  it('accepts HTTP dates and decimal seconds, not arbitrary Date.parse inputs', () => {
    const now = Date.UTC(2026, 0, 1);
    expect(parseRetryAfterSeconds('Thu, 01 Jan 2026 00:00:05 GMT', now)).toBe(
      5
    );
    expect(parseRetryAfterSeconds('Thu Jan  1 00:00:05 2026', now)).toBe(5);
    expect(parseRetryAfterSeconds('Wed, 31 Dec 2025 23:59:59 GMT', now)).toBe(
      0
    );
    expect(parseRetryAfterSeconds(' 005 ', now)).toBe(5);
    expect(parseRetryAfterSeconds('9'.repeat(80), now)).toBeGreaterThan(5);
    for (const value of ['-1', '0.1', '1e2', '2027-01-01', '1, 2', 'nope'])
      expect(parseRetryAfterSeconds(value, now)).toBeUndefined();
  });

  it('never retries a structured application 502 and sanitizes its message', async () => {
    const { calls, fetchImpl } = createFetch(
      '{"error":{"code":"LOOKUP_FAILED","message":"failed\\n\\u001b[31m Bearer\\tfake-token"}}',
      502
    );
    await expect(fetchOpenApi({ fetchImpl })).rejects.toMatchObject({
      status: 502,
      apiCode: 'LOOKUP_FAILED',
      retryable: false,
      message:
        'failed  [31m [redacted] (GET https://jov.ie/api/v1/openapi.json returned HTTP 502)',
      responseBody: expect.not.stringContaining('fake-token'),
    });
    expect(calls).toHaveLength(1);
  });

  it.each(['oversized', 'truncated', 'html'])(
    'uses status-based retries for %s error bodies',
    async kind => {
      let hits = 0;
      let canceled = 0;
      const fetchImpl: FetchImplementation = async () =>
        new Response(
          new ReadableStream({
            pull(stream) {
              if (kind === 'truncated')
                stream.error(new TypeError('terminated'));
              else if (kind === 'oversized')
                stream.enqueue(new Uint8Array(20_000));
              else {
                stream.enqueue(
                  new TextEncoder().encode('<html>offline</html>')
                );
                stream.close();
              }
            },
            cancel: () => {
              canceled++;
            },
          }),
          { status: ++hits === 1 ? 502 : 503, headers: { 'Retry-After': '0' } }
        );
      await expect(fetchOpenApi({ fetchImpl })).rejects.toMatchObject({
        status: 503,
        retryable: true,
        retryAfterSeconds: 0,
        message: expect.stringContaining('temporarily unavailable'),
      });
      expect(hits).toBe(3);
      expect(canceled).toBe(kind === 'oversized' ? 3 : 0);
    }
  );

  it.each([
    'ECONNRESET',
    'UND_ERR_BODY_TIMEOUT',
    'ERR_TLS_CERT_ALTNAME_INVALID',
  ])('discriminates %s on an interrupted success body', async code => {
    let hits = 0;
    const fetchImpl: FetchImplementation = async () =>
      ++hits === 1
        ? new Response(
            new ReadableStream({
              pull(stream) {
                stream.error(new Error('terminated', { cause: { code } }));
              },
            })
          )
        : new Response('{}');
    if (code.startsWith('ERR_TLS')) {
      await expect(fetchOpenApi({ fetchImpl })).rejects.toMatchObject({
        retryable: false,
      });
      expect(hits).toBe(1);
    } else {
      await expect(fetchOpenApi({ fetchImpl })).resolves.toEqual({});
      expect(hits).toBe(2);
    }
  });

  it.each(['hanging fetch', 'retry backoff'])(
    'enforces deadlines during %s',
    async type => {
      let hits = 0;
      const fetchImpl: FetchImplementation = async () => {
        hits++;
        if (type === 'retry backoff')
          throw new Error('fetch failed', { cause: { code: 'ECONNRESET' } });
        return new Promise(() => {});
      };
      await expect(
        fetchOpenApi({ fetchImpl, timeoutMs: 20 })
      ).rejects.toMatchObject({
        message: expect.stringContaining('did not respond within'),
      });
      expect(hits).toBe(1);
    }
  );
});
