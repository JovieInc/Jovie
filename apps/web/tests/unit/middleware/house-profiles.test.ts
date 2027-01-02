import type { NextFetchEvent } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import middleware from '@/proxy';
import { createTestRequest } from './proxy-test-harness';

vi.mock('better-auth/cookies', () => ({
  getSessionCookie: () => null,
}));

const event = { waitUntil: () => {} } as unknown as NextFetchEvent;

describe('house profile routing', () => {
  it.each(['/jovie', '/chloe'])(
    'passes %s to its static page',
    async pathname => {
      const response = await middleware(createTestRequest({ pathname }), event);
      expect(response.status).toBe(200);
      expect(response.headers.get('x-middleware-next')).toBe('1');
    }
  );

  it.each(['/Jovie', '/Chloe', '/jOViE', '/CHLOE'])(
    'normalizes %s before the reserved-name 404',
    async pathname => {
      const response = await middleware(
        createTestRequest({ pathname, searchParams: { from: 'signature' } }),
        event
      );
      expect(response.status).toBe(308);
      const url = new URL(response.headers.get('location') ?? '');
      expect(url.pathname).toBe(pathname.toLowerCase());
      expect(url.search).toBe('?from=signature');
    }
  );
});
