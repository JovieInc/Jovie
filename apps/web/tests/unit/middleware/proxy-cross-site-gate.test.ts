/**
 * Cross-site request gate at the proxy boundary: a forged request that carries
 * a session cookie is refused before any route handler runs.
 *
 * @see apps/web/proxy.ts
 */
import type { NextFetchEvent, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getSessionCookie: vi.fn() }));

vi.mock('better-auth/cookies', () => ({
  getSessionCookie: mocks.getSessionCookie,
}));

import middleware from '@/proxy';
import { createTestRequest } from './proxy-test-harness';

const fetchEvent = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as NextFetchEvent;

async function request(
  method: string,
  headers: Record<string, string>,
  pathname = '/api/account/email'
) {
  const req = createTestRequest({
    pathname,
    hostname: 'jov.ie',
    method,
    headers,
  });
  return (await middleware(req, fetchEvent)) as NextResponse;
}

describe('proxy cross-site request gate', () => {
  beforeEach(() => {
    mocks.getSessionCookie.mockReturnValue('session-token');
  });

  it.each([
    ['a foreign Origin', { origin: 'https://evil.example' }],
    ['an opaque Origin', { origin: 'null' }],
    ['Sec-Fetch-Site: cross-site', { 'sec-fetch-site': 'cross-site' }],
  ])('refuses a signed-in POST with %s', async (_label, headers) => {
    const res = await request('POST', headers);

    expect(res.status).toBe(403);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ error: 'cross_site_request_blocked' });
  });

  it('lets a signed-in same-origin POST through', async () => {
    const res = await request('POST', {
      origin: 'https://jov.ie',
      'sec-fetch-site': 'same-origin',
    });

    expect(res.status).toBeLessThan(300);
  });

  it('lets a signed-in cross-site GET through', async () => {
    const res = await request('GET', { 'sec-fetch-site': 'cross-site' });

    expect(res.status).toBeLessThan(300);
  });

  it('lets a webhook without a session cookie through', async () => {
    mocks.getSessionCookie.mockReturnValue(null);

    const res = await request(
      'POST',
      { origin: 'https://stripe.example', 'sec-fetch-site': 'cross-site' },
      '/api/stripe/webhook'
    );

    expect(res.status).toBeLessThan(300);
  });
});
