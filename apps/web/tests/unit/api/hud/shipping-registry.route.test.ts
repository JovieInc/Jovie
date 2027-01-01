import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockAuthorizeHud = vi.hoisted(() => vi.fn());
const mockRead = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth/hud', () => ({
  authorizeHud: mockAuthorizeHud,
}));

vi.mock('@/lib/ovie/shipping-registry/read.server', () => ({
  readShippingRegistry: mockRead,
}));

describe('GET /api/hud/shipping-registry', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it('refuses a signed-out request before reading sources', async () => {
    mockAuthorizeHud.mockResolvedValue({ ok: false, reason: 'unauthorized' });
    const { GET } = await import('@/app/api/hud/shipping-registry/route');
    const response = await GET(
      new NextRequest('http://localhost/api/hud/shipping-registry')
    );
    expect(response.status).toBe(401);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: 'Unauthorized',
      state: 'unauthorized',
    });
    expect(mockRead).not.toHaveBeenCalled();
  });

  it('returns the registry view for an authorized reader', async () => {
    mockAuthorizeHud.mockResolvedValue({ ok: true, mode: 'session' });
    mockRead.mockResolvedValue({ schema: 'jovie.shipping-registry/v1' });
    const { GET } = await import('@/app/api/hud/shipping-registry/route');
    const response = await GET(
      new NextRequest('http://localhost/api/hud/shipping-registry')
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      schema: 'jovie.shipping-registry/v1',
    });
  });
});
