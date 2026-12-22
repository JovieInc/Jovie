import { beforeEach, describe, expect, it, vi } from 'vitest';

const handlers = vi.hoisted(() => ({
  interviews: vi.fn(),
  ingestion: vi.fn(),
  workflows: vi.fn(),
  merch: vi.fn(),
  merchGenerationRecovery: vi.fn(),
}));
const cronAuth = vi.hoisted(() => vi.fn());
const captureError = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/lib/cron/auth', () => ({ verifyCronRequest: cronAuth }));
vi.mock('@/lib/utils/logger', () => ({ logger: { info: vi.fn() } }));
vi.mock('@/app/api/cron/summarize-interviews/route', () => ({
  GET: handlers.interviews,
}));
vi.mock('@/app/api/cron/process-ingestion-jobs/route', () => ({
  GET: handlers.ingestion,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError }));
vi.mock('@/lib/connectors/workflows/process-workflow-runs', () => ({
  processWorkflowRuns: handlers.workflows,
}));
vi.mock('@/app/api/cron/process-merch-fulfillment/route', () => ({
  GET: handlers.merch,
}));
vi.mock('@/lib/merch/generation-recovery', () => ({
  reconcileMerchGeneration: handlers.merchGenerationRecovery,
}));

import { GET } from '@/app/api/cron/queue-tick/route';
import { runQueueTick, selectQueues } from '@/lib/cron/queue-tick';

const request = new Request('https://jov.ie/api/cron/queue-tick');

describe('queue tick', () => {
  beforeEach(() => {
    cronAuth.mockReset().mockReturnValue(null);
    captureError.mockReset().mockResolvedValue(undefined);
    for (const handler of Object.values(handlers))
      handler
        .mockReset()
        .mockResolvedValue(new Response('{}', { status: 200 }));
  });

  it('runs every queue on the cron tick', async () => {
    const results = await runQueueTick(request, null);
    expect(results.map(r => r.name)).toEqual([
      'interviews',
      'ingestion',
      'workflows',
      'merch',
      'merch-generation-recovery',
    ]);
    expect(results.every(r => r.ok)).toBe(true);
  });

  it('a kick runs only the named queue', async () => {
    const results = await runQueueTick(request, 'merch');
    expect(results.map(r => r.name)).toEqual(['merch']);
    expect(handlers.ingestion).not.toHaveBeenCalled();
    expect(selectQueues('nope,ingestion')).toEqual(['ingestion']);
  });

  it('negative control: a crashing or 5xx queue is reported failed and does not stop the others', async () => {
    handlers.ingestion.mockRejectedValue(new Error('boom'));
    handlers.workflows.mockResolvedValue(new Response('{}', { status: 500 }));
    const results = await runQueueTick(request, null);
    const byName = Object.fromEntries(results.map(r => [r.name, r.ok]));
    expect(byName).toEqual({
      interviews: true,
      ingestion: false,
      workflows: false,
      merch: true,
      'merch-generation-recovery': true,
    });
  });

  it.each([401, 403, 404, 429])(
    'reports a rejected queue as failed (%s)',
    async status => {
      handlers.workflows.mockResolvedValue(new Response('{}', { status }));
      const results = await runQueueTick(request, null);
      expect(results.find(result => result.name === 'workflows')).toMatchObject(
        {
          ok: false,
          status,
        }
      );
      expect(results.filter(result => result.ok)).toHaveLength(4);
      const response = await GET(request);
      expect(response.status).toBe(500);
      expect((await response.json()).ok).toBe(false);
    }
  );

  it('reports nothing when every queue succeeds', async () => {
    await runQueueTick(request, null);
    expect(captureError).not.toHaveBeenCalled();
  });

  it('reports a refused queue by name, status and error', async () => {
    handlers.workflows.mockResolvedValue(
      Response.json({ error: 'Forbidden' }, { status: 403 })
    );
    await runQueueTick(request, null);
    expect(captureError).toHaveBeenCalledTimes(1);
    const [message, error, context] = captureError.mock.calls[0];
    expect(message).toBe('Queue tick: workflows failed');
    expect(error.message).toBe('workflows queue failed with 403: Forbidden');
    expect(context).toEqual({
      route: '/api/cron/queue-tick',
      queue: 'workflows',
      status: 403,
      fingerprint: 'queue-tick:workflows',
    });
  });

  it.each([
    [
      'driver error under a failed query',
      new Error(
        'Failed query: select 1 from users where email = $1\nparams: fan@example.com',
        { cause: new Error('connection terminated') }
      ),
      'merch queue failed with 500: connection terminated',
    ],
    [
      'failed query with no driver error',
      new Error(
        'Failed query: select 1 from users where email = $1\nparams: fan@example.com'
      ),
      'merch queue failed with 500: Failed query: select 1 from users where email = $1',
    ],
    [
      'message with an address in it',
      new Error('no account for fan@example.com'),
      'merch queue failed with 500: no account for [Filtered]',
    ],
  ])('keeps customer data out of the report: %s', async (_, thrown, reason) => {
    handlers.merch.mockRejectedValue(thrown);
    await runQueueTick(request, null);
    expect(captureError).toHaveBeenCalledTimes(1);
    const [, error, context] = captureError.mock.calls[0];
    expect(error.message).toBe(reason);
    expect(error.cause).toBeUndefined();
    expect(JSON.stringify([error.stack, context])).not.toContain('fan@');
  });

  it('rejects unauthorized ticks before loading any queues', async () => {
    cronAuth.mockReturnValue(new Response('unauthorized', { status: 401 }));
    expect((await GET(request)).status).toBe(401);
    for (const handler of Object.values(handlers))
      expect(handler).not.toHaveBeenCalled();
  });

  it('serves a successful named queue kick without caching the result', async () => {
    const response = await GET(new Request(`${request.url}?only=merch`));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(await response.json()).toMatchObject({
      ok: true,
      results: [{ name: 'merch', ok: true, status: 200 }],
    });
    expect(handlers.ingestion).not.toHaveBeenCalled();
  });
});
