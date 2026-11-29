import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  ip: '192.0.2.1',
  perIp: vi.fn(),
  platform: vi.fn(),
}));
vi.mock('@/lib/rate-limit', () => ({
  publicArtistApiLimiter: { limit: mocks.perIp },
  getClientIP: () => mocks.ip,
  createRateLimiter: () => ({ limit: mocks.platform }),
  createRateLimitHeaders: () => ({ 'Retry-After': '60' }),
}));
vi.mock('@/lib/agent-acquisition/music-mcp', () => ({
  createMusicMcpServer: vi.fn(),
}));

import { POST } from './route';

const call = () =>
  POST(
    new Request('https://jov.ie/api/music/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
  );

describe('music MCP rate limit keys', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.perIp.mockResolvedValue({ success: false });
    mocks.platform.mockResolvedValue({ success: false });
  });

  it('gives Claude traffic one platform-wide budget, not a shared IP bucket', async () => {
    mocks.ip = '160.79.106.20';
    const response = await call();
    expect(response.status).toBe(429);
    expect(mocks.platform).toHaveBeenCalledWith('anthropic');
    expect(mocks.perIp).not.toHaveBeenCalled();
  });

  it('keeps every other caller on the per-IP budget', async () => {
    mocks.ip = '198.51.100.9';
    const response = await call();
    expect(response.status).toBe(429);
    expect(mocks.perIp).toHaveBeenCalledWith('198.51.100.9');
    expect(mocks.platform).not.toHaveBeenCalled();
  });
});
