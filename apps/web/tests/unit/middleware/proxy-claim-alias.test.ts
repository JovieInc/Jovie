/**
 * Temporary `/you` and `/u` hops to the live claim page (JOV-17949).
 *
 * @see apps/web/proxy.ts
 * @see apps/web/lib/routing/claim-alias-redirect.ts
 */
import type { NextFetchEvent, NextResponse } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('better-auth/cookies', () => ({
  getSessionCookie: vi.fn().mockReturnValue(null),
}));

import middleware from '@/proxy';
import { createTestRequest, isRedirectTo } from './proxy-test-harness';

const fetchEvent = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as NextFetchEvent;

async function request(
  pathname: string,
  searchParams?: Record<string, string>
) {
  const req = createTestRequest({ pathname, searchParams });
  return (await middleware(req, fetchEvent)) as NextResponse | undefined;
}

describe('proxy claim alias redirects', () => {
  it.each([
    ['/you', undefined],
    ['/u', undefined],
    ['/YOU', undefined],
    ['/U', undefined],
    ['/you', { plan: 'pro', utm_source: 'ig' }],
    ['/u', { plan: 'pro', utm_source: 'ig' }],
    ['/YOU', { plan: 'pro' }],
    ['/U', { plan: 'pro' }],
  ] as const)(
    'temporarily redirects %s to /claim and keeps the query string',
    async (pathname, searchParams) => {
      const res = await request(
        pathname,
        searchParams ? { ...searchParams } : undefined
      );

      expect(res?.status).toBe(307);
      expect(res && isRedirectTo(res, '/claim')).toBe(true);
      const redirectUrl = new URL(
        res?.headers.get('location') ?? '',
        'https://jov.ie'
      );
      expect(redirectUrl.pathname).toBe('/claim');
      if (searchParams) {
        for (const [key, value] of Object.entries(searchParams)) {
          expect(redirectUrl.searchParams.get(key)).toBe(value);
        }
      } else {
        expect(redirectUrl.search).toBe('');
      }
    }
  );

  it.each(['/x', '/tim'])(
    'leaves other one-letter paths and artist pages on their existing route (%s)',
    async pathname => {
      const res = await request(pathname);

      expect(res?.status).not.toBe(307);
      expect(res && isRedirectTo(res, '/claim')).toBeFalsy();
    }
  );
});
