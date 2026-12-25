import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ select: vi.fn(), update: vi.fn() }));
const ok = vi.hoisted(() => async () => new Response('{}', { status: 200 }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db }));
vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn(),
  captureWarning: vi.fn(),
}));
vi.mock('@/app/api/cron/summarize-interviews/route', () => ({ GET: ok }));
vi.mock('@/app/api/cron/process-ingestion-jobs/route', () => ({ GET: ok }));
vi.mock('@/app/api/cron/process-merch-fulfillment/route', () => ({ GET: ok }));
vi.mock('@/lib/merch/generation-recovery', () => ({
  reconcileMerchGeneration: vi.fn(),
}));

const DEPLOYMENT_HOST = 'jovie-a1b2c3d4e-jovie.vercel.app';

function deploymentHostRequest(path: string, secret = 'test-secret') {
  return new Request(`https://${DEPLOYMENT_HOST}${path}`, {
    headers: {
      authorization: `Bearer ${secret}`,
      'x-forwarded-host': DEPLOYMENT_HOST,
    },
  });
}

describe('queue tick on the deployment host Vercel cron uses', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('CRON_SECRET', 'test-secret');
    db.select.mockReset().mockReturnValue({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('runs the workflow queue and returns 200', async () => {
    const { GET } = await import('@/app/api/cron/queue-tick/route');
    const response = await GET(deploymentHostRequest('/api/cron/queue-tick'));
    const body = await response.json();

    expect(
      body.results.filter((result: { ok: boolean }) => !result.ok)
    ).toEqual([]);
    expect(response.status).toBe(200);
    expect(db.select).toHaveBeenCalledTimes(1);
  }, 30_000);

  it('still refuses a wrong secret before touching the workflow queue', async () => {
    const { GET } = await import('@/app/api/cron/queue-tick/route');
    const response = await GET(
      deploymentHostRequest('/api/cron/queue-tick', 'wrong')
    );

    expect(response.status).toBe(401);
    expect(db.select).not.toHaveBeenCalled();
  }, 30_000);
});
