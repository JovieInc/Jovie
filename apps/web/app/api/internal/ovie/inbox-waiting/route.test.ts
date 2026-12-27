import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifySummerOidcRequest: vi.fn(),
  listFounderAsksWaiting: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock('@/lib/ovie/summer-oidc.server', () => ({
  verifySummerOidcRequest: mocks.verifySummerOidcRequest,
}));
vi.mock('@/lib/approvals/inbox-waiting.server', () => ({
  listFounderAsksWaiting: mocks.listFounderAsksWaiting,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.captureError }));

import { GET } from './route';

const request = () =>
  new NextRequest('https://jov.ie/api/internal/ovie/inbox-waiting', {
    headers: { authorization: 'Bearer token' },
  });

describe('GET /api/internal/ovie/inbox-waiting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('refuses callers that are not production Summer', async () => {
    mocks.verifySummerOidcRequest.mockResolvedValue(false);
    const response = await GET(request());
    expect(response.status).toBe(401);
    expect(mocks.listFounderAsksWaiting).not.toHaveBeenCalled();
  });

  it('returns the waiting founder asks without caching', async () => {
    mocks.verifySummerOidcRequest.mockResolvedValue(true);
    const item = {
      id: '00000000-0000-4000-8000-000000000001',
      source: 'linear',
      ask: 'Approve the pricing page copy?',
      deepLink:
        'https://jov.ie/app/ov/inbox/00000000-0000-4000-8000-000000000001',
      openedAt: '2026-12-26T17:40:00.000Z',
    };
    mocks.listFounderAsksWaiting.mockResolvedValue([item]);
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.json()).toEqual({ items: [item] });
    expect(mocks.listFounderAsksWaiting).toHaveBeenCalledWith(expect.any(Date));
  });

  it('reports an unavailable read as 503', async () => {
    mocks.verifySummerOidcRequest.mockResolvedValue(true);
    mocks.listFounderAsksWaiting.mockRejectedValue(new Error('db down'));
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(mocks.captureError).toHaveBeenCalled();
  });
});
