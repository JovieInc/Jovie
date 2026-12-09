import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn().mockResolvedValue(undefined),
  captureWarning: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: {
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

import { captureError } from '@/lib/error-tracking';
import { parseJsonBody } from '@/lib/http/parse-json';
import { logger } from '@/lib/utils/logger';

describe('parseJsonBody', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns parsed JSON for valid payloads', async () => {
    const request = new Request('https://example.com/api', {
      method: 'POST',
      body: JSON.stringify({ foo: 'bar' }),
      headers: { 'Content-Type': 'application/json' },
    });

    const result = await parseJsonBody<{ foo: string }>(request, {
      route: 'POST /test',
    });

    expect(result.ok).toBe(true);
    expect(result.ok && result.data).toEqual({ foo: 'bar' });
  });

  it('logs and captures parse failures', async () => {
    const request = new Request('https://example.com/api', {
      method: 'POST',
      body: 'not-json',
      headers: { 'Content-Type': 'application/json' },
    });

    const result = await parseJsonBody(request, {
      route: 'POST /test',
      headers: { 'Cache-Control': 'no-store' },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      const payload = await result.response.json();
      expect(payload.error).toBe('Invalid JSON in request body');
      expect(payload.details).toBeUndefined();
    }

    expect(captureError).toHaveBeenCalledWith(
      '[POST /test] JSON parse failed',
      expect.any(SyntaxError),
      expect.objectContaining({
        context: 'json_parse_failure',
        route: 'POST /test',
        requestUrl: 'https://example.com/api',
        contentType: 'application/json',
      })
    );
  });

  it('includes error details in development mode', async () => {
    vi.stubEnv('NODE_ENV', 'development');

    const request = new Request('https://example.com/api', {
      method: 'POST',
      body: 'oops',
    });

    const result = await parseJsonBody(request, {
      route: 'POST /dev',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      const payload = await result.response.json();
      expect(payload.details).toContain('Unexpected');
    }

    vi.unstubAllEnvs();
  });

  it('rejects oversized Content-Length with 413 without reporting to Sentry', async () => {
    const request = new Request('https://example.com/api/chat', {
      method: 'POST',
      body: JSON.stringify({ messages: [] }),
      headers: {
        'Content-Type': 'application/json',
        'content-length': '1630428',
      },
    });

    const result = await parseJsonBody(request, {
      route: 'POST /api/chat',
      maxBodySize: 256 * 1024,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(413);
      const payload = await result.response.json();
      expect(payload.error).toBe('Request body too large');
    }

    expect(captureError).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      '[POST /api/chat] Request body too large',
      expect.objectContaining({
        contentLength: '1630428',
        maxBodySize: 256 * 1024,
      })
    );
  });

  it('rejects form-encoded bodies with 415 without reporting to Sentry', async () => {
    const request = new Request('https://example.com/api/links', {
      method: 'POST',
      body: 'url=https%3A%2F%2Fopen.spotify.com%2Ftrack%2Fabc',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
      },
    });

    const result = await parseJsonBody(request, { route: 'POST /api/links' });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(415);
      const payload = await result.response.json();
      expect(payload.error).toBe('Unsupported Media Type');
    }
    expect(captureError).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      '[POST /api/links] Unsupported request content type',
      expect.objectContaining({
        contentType: 'application/x-www-form-urlencoded; charset=utf-8',
      })
    );
  });

  it('rejects multipart bodies with 415', async () => {
    const request = new Request('https://example.com/api', {
      method: 'POST',
      body: '------boundary\r\nContent-Disposition: form-data; name="url"\r\n\r\nhttps://example.com\r\n------boundary--\r\n',
      headers: { 'Content-Type': 'multipart/form-data; boundary=----boundary' },
    });

    const result = await parseJsonBody(request, { route: 'POST /test' });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(415);
    }
    expect(captureError).not.toHaveBeenCalled();
  });

  it('still parses JSON sent as text/plain (sendBeacon)', async () => {
    const request = new Request('https://example.com/api', {
      method: 'POST',
      body: JSON.stringify({ event: 'view' }),
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    });

    const result = await parseJsonBody<{ event: string }>(request, {
      route: 'POST /beacon',
    });

    expect(result.ok).toBe(true);
    expect(result.ok && result.data).toEqual({ event: 'view' });
  });

  it('returns fallback when empty body is allowed', async () => {
    const request = new Request('https://example.com/api', {
      method: 'POST',
    });

    const result = await parseJsonBody<{ defaulted: boolean }>(request, {
      route: 'POST /cron',
      allowEmptyBody: true,
      emptyBodyValue: { defaulted: true },
    });

    expect(result.ok).toBe(true);
    expect(result.ok && result.data).toEqual({ defaulted: true });
    expect(captureError).not.toHaveBeenCalled();
  });
});
