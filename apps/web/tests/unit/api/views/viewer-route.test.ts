import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getOptionalAuth: vi.fn(),
  requireAuth: vi.fn(),
  viewerState: vi.fn(),
  revoke: vi.fn(),
  limit: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/cached', () => ({
  getOptionalAuth: mocks.getOptionalAuth,
}));
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: mocks.requireAuth }));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/rate-limit', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/rate-limit')>()),
  generalLimiter: { limit: mocks.limit },
}));
vi.mock('@/lib/views/service.server', () => ({
  getSharedViewViewerState: mocks.viewerState,
  revokeView: mocks.revoke,
}));

import { DELETE, GET } from '@/app/api/views/[token]/route';

const token = 'a'.repeat(32);
const context = { params: Promise.resolve({ token }) };
const url = `http://localhost/api/views/${token}`;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.limit.mockResolvedValue({ success: true });
});

describe('GET /api/views/[token]', () => {
  it('returns anonymous without querying viewer ownership', async () => {
    mocks.getOptionalAuth.mockResolvedValue({ userId: null });
    const response = await GET(new NextRequest(url), context);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ state: 'anonymous' });
    expect(mocks.viewerState).not.toHaveBeenCalled();
  });

  it('returns only the signed-in viewer state', async () => {
    mocks.getOptionalAuth.mockResolvedValue({ userId: 'viewer' });
    mocks.viewerState.mockResolvedValue('saved');
    const response = await GET(new NextRequest(url), context);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ state: 'saved' });
    expect(mocks.viewerState).toHaveBeenCalledWith(token, 'viewer');
  });

  it('returns a non-cacheable 404 for an unavailable view', async () => {
    mocks.getOptionalAuth.mockResolvedValue({ userId: 'viewer' });
    mocks.viewerState.mockResolvedValue(null);
    const response = await GET(new NextRequest(url), context);
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});

describe('DELETE /api/views/[token]', () => {
  const request = new NextRequest(url, { method: 'DELETE' });

  it('requires an authenticated viewer', async () => {
    mocks.requireAuth.mockResolvedValue({
      error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    });
    expect((await DELETE(request, context)).status).toBe(401);
    expect(mocks.revoke).not.toHaveBeenCalled();
  });

  it('uses the authenticated user as the owner', async () => {
    mocks.requireAuth.mockResolvedValue({ userId: 'owner', error: null });
    mocks.revoke.mockResolvedValue(true);
    expect((await DELETE(request, context)).status).toBe(204);
    expect(mocks.revoke).toHaveBeenCalledWith(token, 'owner');
  });

  it('does not disclose whether another viewer owns the token', async () => {
    mocks.requireAuth.mockResolvedValue({ userId: 'viewer', error: null });
    mocks.revoke.mockResolvedValue(false);
    expect((await DELETE(request, context)).status).toBe(404);
  });
});
