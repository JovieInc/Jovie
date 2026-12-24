import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockCreate = vi.hoisted(() => vi.fn());
const mockRelease = vi.hoisted(() => vi.fn());
const mockAtomic = vi.hoisted(() => vi.fn());

vi.mock('@/lib/accounts/test-account-lease', () => ({
  createTestAccountLease: mockCreate,
  releaseTestAccountLease: mockRelease,
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: mockAtomic,
}));

const CREATE = 'http://localhost/api/internal/test-accounts';
const RELEASE = 'http://localhost/api/internal/test-accounts/release';
const auth = { Authorization: `${'Bear' + 'er'} test-secret` };

function post(url: string, body: unknown, headers: Record<string, string>) {
  return new NextRequest(url, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('test-account lease routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    vi.stubEnv('CRON_SECRET', 'test-secret');
    vi.stubEnv('NODE_ENV', 'production');
    mockAtomic.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn('tx')
    );
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });

  afterEach(() => vi.unstubAllEnvs());

  it('refuses both routes without the cron secret and touches nothing', async () => {
    const { POST: create } = await import(
      '@/app/api/internal/test-accounts/route'
    );
    const { POST: release } = await import(
      '@/app/api/internal/test-accounts/release/route'
    );
    const wrong = { Authorization: `${'Bear' + 'er'} wrong` };
    expect(
      (await create(post(CREATE, { owner: 'a', runId: 'r' }, wrong))).status
    ).toBe(401);
    expect(
      (await release(post(RELEASE, { leaseId: 'l', releaseToken: 't' }, wrong)))
        .status
    ).toBe(401);
    expect(mockAtomic).not.toHaveBeenCalled();
  });

  it.each([
    ['signup@canary.example.test', 'signup@canary.example.test'],
    [undefined, ''],
  ])(
    'leases an inbox address only on the configured mailbox (%s)',
    async (configured, passed) => {
      vi.stubEnv('E2E_PROD_SIGNUP_EMAIL_BASE', configured);
      mockCreate.mockResolvedValue({
        ok: false,
        reason: 'no_free_inbox_address',
      });
      const { POST } = await import('@/app/api/internal/test-accounts/route');
      const response = await POST(
        post(CREATE, { owner: 'a', runId: 'r', inbox: true }, auth)
      );
      expect(response.status).toBe(429);
      expect(mockCreate).toHaveBeenCalledWith('tx', {
        owner: 'a',
        runId: 'r',
        inboxMailboxBase: passed,
      });
    }
  );

  it('creates a lease as the system actor and returns the minted address', async () => {
    mockCreate.mockResolvedValue({
      ok: true,
      leaseId: 'lease-1',
      email: 'browse-ready+synthetic-prodcert-labc@jov.ie',
      expiresAt: '2026-11-21T12:00:00.000Z',
      releaseToken: 'tok',
    });
    const { POST } = await import('@/app/api/internal/test-accounts/route');
    const response = await POST(
      post(CREATE, { owner: 'summer', runId: 'r1', ttlHours: 6 }, auth)
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      leaseId: 'lease-1',
      email: 'browse-ready+synthetic-prodcert-labc@jov.ie',
    });
    expect(mockCreate).toHaveBeenCalledWith('tx', {
      owner: 'summer',
      runId: 'r1',
      ttlHours: 6,
    });
    expect(mockAtomic).toHaveBeenCalledWith(expect.any(Function), {
      actorId: 'jovie-test-account-lease',
      system: true,
      retry: 'never',
    });
  });

  it('never lets the caller choose the address', async () => {
    const { POST } = await import('@/app/api/internal/test-accounts/route');
    mockCreate.mockResolvedValue({ ok: false, reason: 'invalid_input' });
    await POST(
      post(
        CREATE,
        { owner: 'summer', runId: 'r1', email: 'fan@example.com' },
        auth
      )
    );
    expect(mockCreate.mock.calls[0]?.[1]).not.toHaveProperty('email');
  });

  it('maps lease refusals to 400 and 429', async () => {
    const { POST } = await import('@/app/api/internal/test-accounts/route');
    mockCreate.mockResolvedValueOnce({ ok: false, reason: 'invalid_input' });
    expect(
      (await POST(post(CREATE, { owner: 'summer', runId: 'r' }, auth))).status
    ).toBe(400);
    mockCreate.mockResolvedValueOnce({
      ok: false,
      reason: 'too_many_open_leases',
    });
    expect(
      (await POST(post(CREATE, { owner: 'summer', runId: 'r' }, auth))).status
    ).toBe(429);
    expect((await POST(post(CREATE, { owner: 'summer' }, auth))).status).toBe(
      400
    );
  });

  it('releases with the token and is 404 otherwise', async () => {
    const { POST } = await import(
      '@/app/api/internal/test-accounts/release/route'
    );
    mockRelease.mockResolvedValueOnce({
      ok: true,
      leaseId: 'lease-1',
      expiresAt: '2026-11-20T13:00:00.000Z',
    });
    const ok = await POST(
      post(RELEASE, { leaseId: 'lease-1', releaseToken: 'tok' }, auth)
    );
    expect(ok.status).toBe(200);
    expect(mockRelease).toHaveBeenCalledWith('tx', {
      leaseId: 'lease-1',
      releaseToken: 'tok',
    });
    mockRelease.mockResolvedValueOnce({ ok: false, reason: 'not_found' });
    const missing = await POST(
      post(RELEASE, { leaseId: 'lease-1', releaseToken: 'bad' }, auth)
    );
    expect(missing.status).toBe(404);
  });
});
