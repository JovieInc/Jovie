import { describe, expect, it, vi } from 'vitest';
import {
  createExtensionCorsHeaders,
  extensionPreflight,
  withExtensionResponse,
} from '@/lib/extensions/http';
import { logger } from '@/lib/utils/logger';

vi.mock('@/lib/utils/logger', () => ({
  logger: { error: vi.fn() },
}));

const origin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const request = (value?: string) =>
  new Request('https://jov.ie/api/extension/summary', {
    headers: value === undefined ? undefined : { Origin: value },
  });

describe('extension HTTP responses', () => {
  it.each([
    undefined,
    '',
    'null',
    'https://jov.ie',
    'moz-extension://abcdefghijklmnopabcdefghijklmnop',
    'chrome-extension://other',
    'chrome-extension://qrstuvwxyzabcdefabcdefghijklmnop',
    `prefix-${origin}`,
    `${origin}/`,
    `${origin}:443`,
    `${origin}?anything`,
    `${origin}, https://example.com`,
  ])('does not grant CORS to %s', value => {
    const headers = new Headers(
      createExtensionCorsHeaders(request(value), 'GET')
    );
    expect([...headers]).toEqual([
      ['cache-control', 'no-store'],
      ['vary', 'Origin'],
    ]);
  });

  it.each(['GET', 'POST'] as const)(
    'grants credentialed %s preflight only to the exact Chrome origin',
    async method => {
      const incoming = new Request('https://jov.ie/api/extension/summary', {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': method },
      });
      const response = extensionPreflight(incoming, method);
      expect(response.status).toBe(204);
      expect(await response.text()).toBe('');
      expect([...response.headers]).toEqual([
        ['access-control-allow-credentials', 'true'],
        ['access-control-allow-headers', 'Content-Type'],
        ['access-control-allow-methods', `${method}, OPTIONS`],
        ['access-control-allow-origin', origin],
        ['cache-control', 'no-store'],
        ['vary', 'Origin'],
      ]);
    }
  );

  it('responds to a non-extension preflight without granting CORS', () => {
    const response = extensionPreflight(request('https://example.com'), 'POST');
    expect(response.status).toBe(204);
    expect(response.headers.has('access-control-allow-origin')).toBe(false);
    expect(response.headers.get('vary')).toBe('Origin');
  });

  it('returns JSON success with the same cache and origin policy', async () => {
    const response = await withExtensionResponse(
      request(origin),
      'GET',
      'Unable to load extension context.',
      async ({ json }) => json({ ready: true })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ready: true });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('vary')).toBe('Origin');
    expect(response.headers.get('access-control-allow-origin')).toBe(origin);
  });

  it.each([
    [new Error('Unauthorized'), 401, 'Unauthorized'],
    [new TypeError('User not found'), 401, 'Unauthorized'],
    [new Error('private detail'), 500, 'Unable to load extension context.'],
    ['Unauthorized', 500, 'Unable to load extension context.'],
  ])('normalizes failure %s to status %s', async (cause, status, error) => {
    vi.mocked(logger.error).mockClear();
    const response = await withExtensionResponse(
      request(origin),
      'GET',
      'Unable to load extension context.',
      async () => {
        throw cause;
      }
    );

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('vary')).toBe('Origin');
    expect(response.headers.get('access-control-allow-origin')).toBe(origin);
    if (status === 500) {
      expect(logger.error).toHaveBeenCalledExactlyOnceWith(error);
    } else {
      expect(logger.error).not.toHaveBeenCalled();
    }
  });
});
