import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';
import { POST as reportFailure } from '@/app/api/stripe/checkout/client-failure/route';

const { auth, limit, capture } = vi.hoisted(() => ({
  auth: vi.fn(async () => ({ userId: 'buyer' })),
  limit: vi.fn(async () => ({ success: true })),
  capture: vi.fn(),
}));
vi.mock('@/lib/auth/cached', () => ({ getOptionalAuth: auth }));
vi.mock('@/lib/rate-limit', () => ({ navigationTelemetryLimiter: { limit } }));
vi.mock('@/lib/observability/revenue-spine', () => ({
  captureRevenueSpineFailure: capture,
}));
const origin = 'https://jov.ie';
it('accepts only signed-in, rate-limited, typed failure reports', async () => {
  const send = (extra: object = {}) =>
    reportFailure(
      new NextRequest(origin, {
        method: 'POST',
        body: JSON.stringify({
          attemptId: crypto.randomUUID(),
          elapsedMs: 4000,
          reason: 'recovered',
          ...extra,
        }),
      })
    );
  auth.mockResolvedValueOnce({ userId: '' });
  expect((await send()).status).toBe(401);
  limit.mockResolvedValueOnce({ success: false });
  expect((await send()).status).toBe(429);
  expect((await send({ message: 'raw' })).status).toBe(400);
  expect((await send({ reason: 'invalid' })).status).toBe(400);
  expect((await send()).status).toBe(204);
  expect(capture).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      failureCode: 'client_recovered',
      severity: 'degraded',
    })
  );
});

it('reports a final browser timeout separately from server timeouts', async () => {
  const response = await reportFailure(
    new NextRequest(origin, {
      method: 'POST',
      body: JSON.stringify({
        attemptId: crypto.randomUUID(),
        elapsedMs: 16000,
        reason: 'timeout',
      }),
    })
  );
  expect(response.status).toBe(204);
  expect(capture).toHaveBeenCalledWith(
    expect.objectContaining({
      failureCode: 'client_timeout',
      severity: 'blocked',
    })
  );
});
