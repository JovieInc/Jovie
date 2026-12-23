// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TeleprompterTakeError } from '@/lib/teleprompter/takes/errors';

const mocks = vi.hoisted(() => ({
  readTakeUsage: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock('@/lib/teleprompter/takes/usage', () => ({
  readTakeUsage: mocks.readTakeUsage,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.captureError }));

import { GET } from '@/app/api/internal/teleprompter-takes/usage/route';

const read = (secret?: string) =>
  GET(
    new NextRequest('http://localhost/api/internal/teleprompter-takes/usage', {
      headers: secret ? { authorization: `Bearer ${secret}` } : {},
    })
  );

describe('take usage route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('CRON_SECRET', 'test-secret');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('refuses callers without the cron secret and reads nothing', async () => {
    expect((await read()).status).toBe(401);
    expect((await read('wrong')).status).toBe(401);
    expect(mocks.readTakeUsage).not.toHaveBeenCalled();
  });

  it('returns the totals uncached', async () => {
    mocks.readTakeUsage.mockResolvedValue({ owners: 2, takes: 3 });
    const response = await read('test-secret');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    await expect(response.json()).resolves.toEqual({ owners: 2, takes: 3 });
  });

  it('names the step that failed instead of reporting zero use', async () => {
    mocks.readTakeUsage.mockRejectedValue(
      new TeleprompterTakeError('take-storage-not-configured', 503)
    );
    const response = await read('test-secret');
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: 'take-storage-not-configured',
    });
    expect(mocks.captureError).toHaveBeenCalledOnce();
  });
});
