import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  entitlements: vi.fn(),
  fetchAsset: vi.fn(),
}));

vi.mock('@/lib/ovie/privacy-lock/access', () => ({
  getOvieOperatorEntitlements: mocks.entitlements,
}));

vi.mock('@/lib/ovie/linear-upload-proxy.server', () => ({
  fetchLinearUploadAsset: mocks.fetchAsset,
}));

describe('GET /api/admin/hud/linear-upload/[...path]', () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.entitlements.mockResolvedValue({
      isAuthenticated: true,
      isAdmin: true,
    });
    mocks.fetchAsset.mockResolvedValue(
      new Response('png-bytes', {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      })
    );
  });

  it('rejects path traversal and arbitrary hosts', async () => {
    const { GET } = await import('./[...path]/route');
    const bad = await GET(
      new NextRequest(
        'https://example.com/api/admin/hud/linear-upload/asset/../secret'
      ),
      { params: Promise.resolve({ path: ['asset', '..', 'secret'] }) }
    );
    expect(bad.status).toBe(400);

    mocks.fetchAsset.mockClear();
    const ok = await GET(
      new NextRequest(
        'https://example.com/api/admin/hud/linear-upload/asset/abc.png'
      ),
      { params: Promise.resolve({ path: ['asset', 'abc.png'] }) }
    );
    expect(ok.status).toBe(200);
    expect(mocks.fetchAsset).toHaveBeenCalledWith('asset/abc.png');
  });
});
