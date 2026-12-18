import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authenticate: vi.fn(),
  record: vi.fn(),
  start: vi.fn(),
  limit: vi.fn(async () => null),
}));
vi.mock('@/lib/fleet-ledger/caller.server', () => ({
  fleetLedgerAccess: () => ({
    name: 'fleet-ledger',
    authorize: async (request: Request) => {
      const caller = await mocks.authenticate(request);
      return caller
        ? { ok: true, auth: caller }
        : { ok: false, status: 401, body: { ok: false, code: 'unauthorized' } };
    },
  }),
}));
vi.mock('@/lib/fleet-ledger/store.server', () => ({
  recordFleetRunEvent: mocks.record,
}));
vi.mock('@/lib/actions/fleet/rate-limit', () => ({
  limitFleetRequest: mocks.limit,
}));
vi.mock('@/lib/ovie/summer-oidc.server', () => ({
  verifySummerOidcRequest: vi.fn(async () => false),
}));
vi.mock('workflow/api', () => ({ start: mocks.start }));
vi.mock('@/workflows/fleet-run-deadline', () => ({
  fleetRunDeadlineWorkflow: 'wf',
}));

const { POST } = await import('./route');

const START = {
  schema: 'jovie.fleet-run/v1',
  kind: 'start',
  agent: 'lanes',
  idempotencyKey: 'tick:1',
  runKey: 'gem:1',
  eventKey: 'gem:1:start',
  occurredAt: '2026-12-18T12:00:00.000Z',
  triggerKind: 'lanes-tick',
  deadlineAt: '2026-12-18T12:30:00.000Z',
};
const post = (body: unknown) =>
  new NextRequest('https://jov.ie/api/internal/ovie/fleet/runs', {
    method: 'POST',
    headers: {
      authorization: 'Bearer token-token-token-token',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });

describe('POST /api/internal/ovie/fleet/runs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticate.mockResolvedValue({ kind: 'token' });
    mocks.record.mockResolvedValue({
      ok: true,
      outcome: 'created',
      runId: 'r1',
      state: 'running',
      attempts: 1,
      deadline: { runId: 'r1', attempt: 1, deadlineAt: START.deadlineAt },
    });
  });

  it('rejects an unauthenticated caller before touching the ledger', async () => {
    mocks.authenticate.mockResolvedValue(null);
    const response = await POST(post(START));
    expect(response.status).toBe(401);
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('validates the event and reports bounded issues', async () => {
    const response = await POST(
      post({ ...START, agent: 'Not A Slug', extra: 1 })
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.code).toBe('invalid_event');
    expect(body.issues.length).toBeGreaterThan(0);
  });

  it('records a start and arms the durable deadline workflow', async () => {
    const response = await POST(post(START));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(mocks.start).toHaveBeenCalledWith('wf', [
      { runId: 'r1', attempt: 1, deadlineAt: START.deadlineAt },
    ]);
  });
});
