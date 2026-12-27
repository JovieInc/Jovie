import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/hud/metrics/route';
import { ServerFetchTimeoutError } from '@/lib/http/server-fetch';

const mockAuthorizeHud = vi.hoisted(() => vi.fn());
const mockGetHudMetrics = vi.hoisted(() => vi.fn());
const mockBuildDegradedHudMetrics = vi.hoisted(() => vi.fn());
const mockCaptureError = vi.hoisted(() => vi.fn());
const mockLoggerError = vi.hoisted(() => vi.fn());
const mockLoggerWarn = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth/hud', () => ({
  authorizeHud: mockAuthorizeHud,
}));

vi.mock('@/lib/hud/metrics', () => ({
  buildDegradedHudMetrics: mockBuildDegradedHudMetrics,
  getHudMetrics: mockGetHudMetrics,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: mockCaptureError,
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: {
    error: mockLoggerError,
    warn: mockLoggerWarn,
  },
}));

describe('GET /api/hud/metrics', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('clears the deadline on a successful poll', async () => {
    vi.useFakeTimers();
    mockAuthorizeHud.mockResolvedValueOnce({ ok: true, mode: 'admin' });
    mockGetHudMetrics.mockResolvedValueOnce({ accessMode: 'admin' });
    const response = await GET(
      new NextRequest('https://example.com/api/hud/metrics')
    );
    expect(await response.json()).toEqual({ accessMode: 'admin' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('bounds stalled aggregation within the original request budget', async () => {
    vi.useFakeTimers();
    mockAuthorizeHud.mockImplementationOnce(
      () =>
        new Promise(resolve =>
          setTimeout(() => resolve({ ok: true, mode: 'kiosk' }), 4000)
        )
    );
    mockGetHudMetrics.mockReturnValueOnce(new Promise(() => {}));
    const fallback = {
      accessMode: 'kiosk',
      overview: { financialDataAvailable: false },
    };
    mockBuildDegradedHudMetrics.mockReturnValueOnce(fallback);
    const pending = GET(new NextRequest('https://example.com/api/hud/metrics'));
    await vi.advanceTimersByTimeAsync(20000);
    expect(mockBuildDegradedHudMetrics).toHaveBeenCalledWith(
      'kiosk',
      expect.objectContaining({
        context: 'HUD metrics aggregation',
      })
    );
    const response = await pending;
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual(fallback);
  });

  it('fails closed when access cannot be established before the deadline', async () => {
    vi.useFakeTimers();
    mockAuthorizeHud.mockReturnValueOnce(new Promise(() => {}));
    const done = vi.fn();
    const pending = GET(
      new NextRequest('https://example.com/api/hud/metrics')
    ).then(done);
    await vi.advanceTimersByTimeAsync(20000);
    expect(done).toHaveBeenCalledWith(expect.objectContaining({ status: 503 }));
    await pending;
    expect(mockGetHudMetrics).not.toHaveBeenCalled();
    expect(mockBuildDegradedHudMetrics).not.toHaveBeenCalled();
  });

  it('returns degraded metrics without reporting timeout errors to Sentry', async () => {
    const request = new NextRequest('http://localhost:3000/api/hud/metrics');
    const timeoutError = new ServerFetchTimeoutError(
      'External request timed out after 8000ms',
      8000,
      'Mercury checking balance'
    );
    const degradedMetrics = {
      accessMode: 'admin',
      operations: { status: 'degraded' },
    };

    mockAuthorizeHud.mockResolvedValueOnce({ ok: true, mode: 'admin' });
    mockGetHudMetrics.mockRejectedValueOnce(timeoutError);
    mockBuildDegradedHudMetrics.mockReturnValueOnce(degradedMetrics);

    const response = await GET(request);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(degradedMetrics);
    expect(mockBuildDegradedHudMetrics).toHaveBeenCalledWith('admin', {
      context: 'Mercury checking balance',
      timeoutMs: 8000,
    });
    expect(mockCaptureError).not.toHaveBeenCalled();
    expect(mockLoggerWarn).toHaveBeenCalledWith(
      'HUD metrics route timed out; returning degraded payload',
      expect.objectContaining({
        route: '/api/hud/metrics',
        context: 'Mercury checking balance',
        timeoutMs: 8000,
      })
    );
    expect(mockLoggerError).not.toHaveBeenCalled();
  });

  it('captures and logs failures with route context', async () => {
    const request = new NextRequest('http://localhost:3000/api/hud/metrics');
    const routeError = new Error('metrics unavailable');

    mockAuthorizeHud.mockResolvedValueOnce({ ok: true, mode: 'hud' });
    mockGetHudMetrics.mockRejectedValueOnce(routeError);

    const response = await GET(request);

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: 'Failed to load HUD metrics',
    });
    expect(mockCaptureError).toHaveBeenCalledWith(
      'HUD metrics route failed',
      routeError,
      expect.objectContaining({
        route: '/api/hud/metrics',
      })
    );
    expect(mockLoggerError).toHaveBeenCalledWith(
      'Error in HUD metrics API:',
      routeError
    );
  });
});
