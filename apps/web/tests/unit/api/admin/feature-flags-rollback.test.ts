import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/admin/feature-flags/rollback/route';

const requireAdmin = vi.hoisted(() => vi.fn());
vi.mock('@/lib/admin/middleware', () => ({ requireAdmin }));

describe('POST /api/admin/feature-flags/rollback', () => {
  beforeEach(() => {
    requireAdmin.mockReset();
  });

  it('rejects changes even from a fresh admin session', async () => {
    requireAdmin.mockResolvedValue(null);
    const response = await POST(
      new Request('http://localhost/api/admin/feature-flags/rollback', {
        method: 'POST',
        body: '{"flagKey":"SPOTIFY_OAUTH","envTier":"prod","enabled":true,"auditEventId":"6c08eac8-f019-11ef-a924-17e94be34f9b"}',
      })
    );

    expect(requireAdmin).toHaveBeenCalledWith({ session: 'fresh' });
    expect(response.status).toBe(410);
  });

  it('preserves access errors', async () => {
    const denied = new Response(null, { status: 403 });
    requireAdmin.mockResolvedValue(denied);
    const response = await POST(
      new Request('http://localhost/api/admin/feature-flags/rollback', {
        method: 'POST',
      })
    );

    expect(response).toBe(denied);
  });
});
