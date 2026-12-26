/**
 * `/you` and `/u` serve the parked claim page. They must not hop to `/claim`.
 *
 * @see apps/web/proxy.ts
 * @see apps/web/app/you/page.tsx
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

describe('proxy claim page routes', () => {
  it.each([
    ['/you', undefined],
    ['/u', undefined],
    ['/YOU', undefined],
    ['/U', undefined],
    ['/you', { plan: 'pro', utm_source: 'ig' }],
    ['/u', { plan: 'pro', utm_source: 'ig' }],
  ] as const)(
    'does not redirect %s to /claim',
    async (pathname, searchParams) => {
      const res = await request(
        pathname,
        searchParams ? { ...searchParams } : undefined
      );

      expect(res?.status).not.toBe(307);
      expect(res && isRedirectTo(res, '/claim')).toBeFalsy();
    }
  );
});
