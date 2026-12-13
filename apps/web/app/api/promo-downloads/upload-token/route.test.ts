import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  entitlements: vi.fn(),
  session: vi.fn(),
  handleUpload: vi.fn(),
  uploadTokenLimit: vi.fn(),
}));

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuth: mocks.requireAuth,
}));
vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: mocks.entitlements,
}));
vi.mock('@/lib/auth/session', () => ({
  getSessionContext: mocks.session,
}));
vi.mock('@vercel/blob/client', () => ({
  handleUploadPresigned: mocks.handleUpload,
}));
vi.mock('@/lib/blob-presigned', () => ({
  issueBlobPutUploadToken: vi.fn(),
}));
vi.mock('@/lib/audio/blob-path', () => ({
  getAudioBlobPathPrefix: () => 'promo/',
}));
vi.mock('@/lib/rate-limit', () => ({
  uploadTokenIssueLimiter: { limit: mocks.uploadTokenLimit },
  createRateLimitHeaders: (result: { remaining: number; reset: Date }) => ({
    'Retry-After': '60',
    'X-RateLimit-Limit': '30',
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': result.reset.toISOString(),
  }),
  rateLimitDenialMessage: (
    result: { unavailable?: boolean },
    exhausted: string
  ) =>
    result.unavailable ? 'This action is temporarily unavailable.' : exhausted,
  rateLimitDenialStatus: (result: { unavailable?: boolean }) =>
    result.unavailable ? 503 : 429,
}));

describe('POST /api/promo-downloads/upload-token', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAuth.mockResolvedValue({
      userId: 'clerk_1',
      error: null,
    });
    mocks.entitlements.mockResolvedValue({ isPro: true });
    mocks.session.mockResolvedValue({
      profile: { id: 'profile_1' },
    });
    mocks.handleUpload.mockResolvedValue({ token: 'ok' });
    mocks.uploadTokenLimit.mockResolvedValue({
      success: true,
      limit: 30,
      remaining: 29,
      reset: new Date('2030-01-01T00:01:00.000Z'),
    });
  });

  it('returns 403 when entitlements.isPro is false', async () => {
    mocks.entitlements.mockResolvedValue({ isPro: false });

    const { POST } = await import('./route');
    const response = await POST(
      new Request('http://localhost/api/promo-downloads/upload-token', {
        method: 'POST',
        body: JSON.stringify({}),
      }) as never
    );

    expect(response.status).toBe(403);
    expect(mocks.entitlements).toHaveBeenCalledOnce();
    expect(mocks.handleUpload).not.toHaveBeenCalled();
  });

  it('issues upload tokens for pro members', async () => {
    const { POST } = await import('./route');
    const response = await POST(
      new Request('http://localhost/api/promo-downloads/upload-token', {
        method: 'POST',
        body: JSON.stringify({}),
      }) as never
    );

    expect(response.status).toBe(200);
    expect(mocks.handleUpload).toHaveBeenCalledOnce();
  });

  it('returns 429 and mints no token when the upload-token budget is spent', async () => {
    mocks.uploadTokenLimit.mockResolvedValue({
      success: false,
      limit: 30,
      remaining: 0,
      reset: new Date('2030-01-01T00:01:00.000Z'),
    });

    const { POST } = await import('./route');
    const response = await POST(
      new Request('http://localhost/api/promo-downloads/upload-token', {
        method: 'POST',
        body: JSON.stringify({}),
      }) as never
    );

    expect(response.status).toBe(429);
    expect(response.headers.get('X-RateLimit-Remaining')).toBe('0');
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(mocks.uploadTokenLimit).toHaveBeenCalledWith('clerk_1');
    expect(mocks.handleUpload).not.toHaveBeenCalled();
  });
});
