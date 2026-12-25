import type { NextFetchEvent, NextResponse } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('better-auth/cookies', () => ({ getSessionCookie: () => null }));

import middleware from '@/proxy';
import {
  IN_APP_BROWSERS,
  META_CRAWLERS,
} from '../../fixtures/meta-user-agents';
import { createTestRequest } from './proxy-test-harness';

const fetchEvent = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as NextFetchEvent;

async function confirmLink(userAgent: string) {
  const req = createTestRequest({
    pathname: '/api/link/abc123',
    hostname: 'jov.ie',
    method: 'POST',
    headers: { 'user-agent': userAgent },
  });
  return (await middleware(req, fetchEvent)) as NextResponse;
}

describe('sensitive links at the proxy', () => {
  it.each(IN_APP_BROWSERS)(
    'lets %s through to the route',
    async (_, userAgent) => {
      const res = await confirmLink(userAgent);

      expect(res.status).toBe(200);
      expect(res.headers.get('x-middleware-next')).toBe('1');
    }
  );

  it.each(META_CRAWLERS)('refuses %s', async (_, userAgent) => {
    const res = await confirmLink(userAgent);

    expect(res.status).toBe(204);
    expect(res.headers.get('x-middleware-next')).toBeNull();
  });
});
