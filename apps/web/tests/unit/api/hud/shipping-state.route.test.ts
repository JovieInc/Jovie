import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockAuthorizeHud = vi.hoisted(() => vi.fn());
const mockPublish = vi.hoisted(() => vi.fn());
const mockReadCached = vi.hoisted(() => vi.fn());
const mockHasCached = vi.hoisted(() => vi.fn());
const mockCaptureError = vi.hoisted(() => vi.fn());
const mockLoggerError = vi.hoisted(() => vi.fn());
const mockCreateLiveReaders = vi.hoisted(() => vi.fn());
const mockDefaultLiveIo = vi.hoisted(() => vi.fn());
const mockFetch = vi.hoisted(() => vi.fn());
const mockScheduleAfter = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth/hud', () => ({
  authorizeHud: mockAuthorizeHud,
}));

vi.mock('@/lib/ovie/shipping-state', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/lib/ovie/shipping-state')>();
  return {
    ...actual,
    publishShippingState: mockPublish,
  };
});

vi.mock('@/lib/ovie/shipping-state/configured.server', () => ({
  hasCachedConfiguredShippingState: mockHasCached,
  publishConfiguredShippingState: mockPublish,
  readCachedConfiguredShippingState: mockReadCached,
}));

vi.mock('@/lib/ovie/shipping-state/live', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/lib/ovie/shipping-state/live')>();
  return {
    ...actual,
    createLiveShippingStateReaders: mockCreateLiveReaders,
    defaultLiveIo: mockDefaultLiveIo,
  };
});

vi.mock('@/lib/next/schedule-after', () => ({
  scheduleAfter: mockScheduleAfter,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: mockCaptureError,
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { error: mockLoggerError },
}));

vi.mock('@/lib/env-server', () => ({
  env: {
    HUD_GITHUB_TOKEN: 'token',
    HUD_GITHUB_OWNER: 'JovieInc',
    HUD_GITHUB_REPO: 'Jovie',
  },
}));

describe('GET /api/hud/shipping-state', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mockScheduleAfter.mockImplementation((task: () => unknown) => {
      void task();
      return true;
    });
    mockCreateLiveReaders.mockReturnValue({});
    mockDefaultLiveIo.mockReturnValue({ fetch: mockFetch });
    mockHasCached.mockReturnValue(true);
    mockReadCached.mockReturnValue({
      schema: 'ovie.shipping-state.v1',
      state: 'fresh',
      publishing: true,
      latencyMs: 12,
    });
    mockPublish.mockResolvedValue({ schema: 'ovie.shipping-state.v1' });
  });

  it('returns 401 when HUD auth fails', async () => {
    mockAuthorizeHud.mockResolvedValue({ ok: false, reason: 'unauthorized' });
    const { GET } = await import('@/app/api/hud/shipping-state/route');
    const response = await GET(
      new NextRequest('http://localhost/api/hud/shipping-state')
    );
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      error: 'Unauthorized',
      state: 'unauthorized',
    });
    expect(mockPublish).not.toHaveBeenCalled();
    expect(mockReadCached).not.toHaveBeenCalled();
  });

  it('answers an anonymous poll from cookie presence alone, before any auth work', async () => {
    mockAuthorizeHud.mockResolvedValue({ ok: false, reason: 'unauthorized' });

    const { GET } = await import('@/app/api/hud/shipping-state/route');
    const response = await GET(
      new NextRequest('http://localhost/api/hud/shipping-state')
    );

    expect(mockAuthorizeHud).toHaveBeenCalledWith(null, {
      hasSessionCookie: false,
    });
    expect(response.status).toBe(401);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: 'Unauthorized',
      state: 'unauthorized',
    });
    expect(mockPublish).not.toHaveBeenCalled();
    expect(mockReadCached).not.toHaveBeenCalled();
  });

  it.each([
    ['1', undefined, true],
    ['1', 'production', false],
    [undefined, undefined, false],
  ])(
    'counts the bypass cookie as a session only where the bypass is enabled (%s, %s)',
    async (bypass, vercelEnv, expected) => {
      vi.stubEnv('E2E_USE_TEST_AUTH_BYPASS', bypass);
      vi.stubEnv('VERCEL_ENV', vercelEnv);
      try {
        mockAuthorizeHud.mockResolvedValue({
          ok: false,
          reason: 'unauthorized',
        });
        const { GET } = await import('@/app/api/hud/shipping-state/route');
        await GET(
          new NextRequest('http://localhost/api/hud/shipping-state', {
            headers: { cookie: '__e2e_test_user_id=user_capture' },
          })
        );
        expect(mockAuthorizeHud).toHaveBeenCalledWith(null, {
          hasSessionCookie: expected,
        });
      } finally {
        vi.unstubAllEnvs();
      }
    }
  );

  it('rejects path and actuation query parameters without reading sources or dispatching', async () => {
    mockAuthorizeHud.mockResolvedValue({ ok: true, mode: 'admin' });
    const { GET } = await import('@/app/api/hud/shipping-state/route');
    const response = await GET(
      new NextRequest(
        'http://localhost/api/hud/shipping-state?path=/etc/passwd&action=dispatch&cmd=retry&file=/var/log/syslog'
      )
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      state: 'error',
    });
    expect(mockPublish).not.toHaveBeenCalled();
    expect(mockReadCached).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('serves the aged projection immediately and reconciles in the background when past freshness', async () => {
    mockAuthorizeHud.mockResolvedValue({ ok: true, mode: 'admin' });
    mockReadCached.mockReturnValue({
      schema: 'ovie.shipping-state.v1',
      state: 'stale',
      publishing: true,
      observationTimestamp: new Date(Date.now() - 120_000).toISOString(),
    });
    // Background reconcile starts but must not delay the cached response.
    mockPublish.mockReturnValue(new Promise(() => {}));
    const { GET } = await import('@/app/api/hud/shipping-state/route');
    const response = await GET(
      new NextRequest('http://localhost/api/hud/shipping-state')
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ state: 'stale' });
    expect(mockScheduleAfter).toHaveBeenCalledTimes(1);
    expect(mockPublish).toHaveBeenCalledTimes(1);
  });

  it('still serves the aged projection when background reconciliation later fails', async () => {
    mockAuthorizeHud.mockResolvedValue({ ok: true, mode: 'admin' });
    mockReadCached.mockReturnValue({
      schema: 'ovie.shipping-state.v1',
      state: 'stale',
      publishing: true,
      observationTimestamp: new Date(Date.now() - 120_000).toISOString(),
    });
    mockPublish.mockRejectedValue(new Error('boom'));
    const { GET } = await import('@/app/api/hud/shipping-state/route');
    const response = await GET(
      new NextRequest('http://localhost/api/hud/shipping-state')
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ state: 'stale' });
    expect(mockScheduleAfter).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(mockCaptureError).toHaveBeenCalled());
  });

  it('returns the local projection without waiting for reconciliation', async () => {
    mockAuthorizeHud.mockResolvedValue({ ok: true, mode: 'admin' });
    mockPublish.mockReturnValue(new Promise(() => {}));
    const { GET } = await import('@/app/api/hud/shipping-state/route');
    const response = await GET(
      new NextRequest('http://localhost/api/hud/shipping-state')
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toMatchObject({
      schema: 'ovie.shipping-state.v1',
      publishing: true,
    });
    expect(mockReadCached).toHaveBeenCalledTimes(1);
    expect(mockPublish).toHaveBeenCalledTimes(1);
  });

  it('measures inline on a cold instance instead of serving an unknown shell', async () => {
    mockAuthorizeHud.mockResolvedValue({ ok: true, mode: 'admin' });
    mockHasCached.mockReturnValue(false);
    mockPublish.mockResolvedValue({
      schema: 'ovie.shipping-state.v1',
      state: 'fresh',
      delivery: { mergeQueueDepth: { state: 'measured-nonzero', value: 4 } },
    });
    const { GET } = await import('@/app/api/hud/shipping-state/route');
    const response = await GET(
      new NextRequest('http://localhost/api/hud/shipping-state')
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toMatchObject({
      state: 'fresh',
      delivery: { mergeQueueDepth: { value: 4 } },
    });
    expect(mockPublish).toHaveBeenCalledTimes(1);
    expect(mockReadCached).not.toHaveBeenCalled();
  });

  it('keeps the cold measurement alive past the response when it outlasts the inline wait', async () => {
    vi.useFakeTimers();
    try {
      mockAuthorizeHud.mockResolvedValue({ ok: true, mode: 'admin' });
      mockHasCached.mockReturnValue(false);
      mockPublish.mockReturnValue(new Promise(() => {}));
      const { GET } = await import('@/app/api/hud/shipping-state/route');
      const pending = GET(
        new NextRequest('http://localhost/api/hud/shipping-state')
      );
      await vi.advanceTimersByTimeAsync(2_300);
      const response = await pending;
      expect(response.status).toBe(200);
      expect(mockScheduleAfter).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns 500 when the cold-instance measurement throws', async () => {
    mockAuthorizeHud.mockResolvedValue({ ok: true, mode: 'admin' });
    mockHasCached.mockReturnValue(false);
    mockPublish.mockRejectedValue(new Error('boom'));
    const { GET } = await import('@/app/api/hud/shipping-state/route');
    const response = await GET(
      new NextRequest('http://localhost/api/hud/shipping-state')
    );
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({
      state: 'unavailable',
    });
  });

  it('serves per-source freshness read-only, never coercing stale or unknown to healthy', async () => {
    mockAuthorizeHud.mockResolvedValue({ ok: true, mode: 'admin' });
    mockReadCached.mockReturnValue({
      schema: 'ovie.shipping-state.v1',
      state: 'stale',
      publishing: true,
      latencyMs: 12,
      sources: {
        'lanes-status': {
          sourceId: 'lanes-status',
          state: 'stale',
          observedAt: '2026-09-03T00:00:00.000Z',
          freshnessDeadline: '2026-09-03T00:10:00.000Z',
        },
        'summer-runtime': {
          sourceId: 'summer-runtime',
          state: 'unknown',
          observedAt: null,
          freshnessDeadline: null,
        },
      },
    });
    const { GET } = await import('@/app/api/hud/shipping-state/route');
    const response = await GET(
      new NextRequest('http://localhost/api/hud/shipping-state')
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const body = await response.json();
    expect(body.sources['lanes-status'].state).toBe('stale');
    expect(body.sources['lanes-status'].freshnessDeadline).toBe(
      '2026-09-03T00:10:00.000Z'
    );
    expect(body.sources['summer-runtime'].state).toBe('unknown');
    expect(body.sources['summer-runtime'].observedAt).toBeNull();
    expect(mockReadCached).toHaveBeenCalledTimes(1);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('does not export actuation methods', async () => {
    const route = await import('@/app/api/hud/shipping-state/route');
    expect('POST' in route).toBe(false);
    expect('PUT' in route).toBe(false);
    expect('DELETE' in route).toBe(false);
    expect('PATCH' in route).toBe(false);
  });
});
