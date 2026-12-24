import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildAgentHandoffDiscovery } from '@/lib/acquisition/agent-handoff';
import { AGENT_INTENT_QUERY } from '@/lib/acquisition/agent-intent';
import { openFirstTouchEnvelope } from '@/lib/acquisition/first-touch-envelope';
import { supportedAgentDecision } from '@/tests/fixtures/agent-handoff';

const mockGetCachedAuth = vi.hoisted(() => vi.fn());
const mockExecute = vi.hoisted(() => vi.fn());
const mockAtomic = vi.hoisted(() => vi.fn());
const mockAcquisitionIpLimit = vi.hoisted(() => vi.fn());
const mockAcquisitionGlobalLimit = vi.hoisted(() => vi.fn());
const mockClaimTrafficWrite = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth/cached', () => ({ getCachedAuth: mockGetCachedAuth }));
vi.mock('@/lib/db', () => ({ db: { execute: mockExecute } }));
vi.mock('@/lib/traffic/write-dedupe', () => ({
  claimTrafficWrite: mockClaimTrafficWrite,
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (fn: (tx: unknown) => unknown, options: unknown) => {
    mockAtomic(options);
    return fn({ execute: mockExecute });
  },
}));
vi.mock('@/lib/rate-limit', () => ({
  acquisitionCaptureIpLimiter: { limit: mockAcquisitionIpLimit },
  acquisitionCaptureGlobalLimiter: { limit: mockAcquisitionGlobalLimit },
  createRateLimitHeaders: () => ({ 'Retry-After': '60' }),
  getClientIP: () => '203.0.113.42',
  rateLimitDenialMessage: (
    result: { unavailable?: boolean },
    exhausted: string,
    unavailable: string
  ) => (result.unavailable ? unavailable : exhausted),
  rateLimitDenialStatus: (result: { unavailable?: boolean }) =>
    result.unavailable ? 503 : 429,
}));

import { ACQUISITION_MAX_BODY_BYTES, POST } from './route';

const RATE_LIMIT_RESET = new Date('2026-09-20T01:00:00.000Z');

function allowedRateLimit() {
  return {
    success: true,
    limit: 120,
    remaining: 119,
    reset: RATE_LIMIT_RESET,
    backend: 'redis' as const,
  };
}

function deniedRateLimit(unavailable = false) {
  return {
    success: false,
    limit: 120,
    remaining: 0,
    reset: RATE_LIMIT_RESET,
    backend: unavailable ? ('unavailable' as const) : ('redis' as const),
    ...(unavailable ? { unavailable: true } : {}),
  };
}

function resetRateLimitMocks() {
  mockAcquisitionIpLimit.mockReset().mockResolvedValue(allowedRateLimit());
  mockAcquisitionGlobalLimit.mockReset().mockResolvedValue(allowedRateLimit());
}

function request(acquisitionId = '7f5bb735-8e88-4d78-ae32-5228cc12a8bb') {
  return new NextRequest('http://localhost/api/acquisition', {
    method: 'POST',
    body: JSON.stringify({
      acquisitionId,
      capturedAt: '2026-09-20T00:00:00.000Z',
      firstTouch: { source: 'organic', campaign: 'release' },
    }),
  });
}

describe('POST /api/acquisition', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    resetRateLimitMocks();
    mockClaimTrafficWrite.mockReset().mockResolvedValue('claimed');
    mockExecute.mockResolvedValue({ rows: [{ id: 'journey' }] });
  });

  it('stays database-free during secretless visual capture', async () => {
    vi.stubEnv('E2E_VISUAL_CAPTURE_SYNTHETIC_AUTH', '1');

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ recorded: false, linked: false });
    expect(mockAcquisitionIpLimit).not.toHaveBeenCalled();
    expect(mockAcquisitionGlobalLimit).not.toHaveBeenCalled();
    expect(mockGetCachedAuth).not.toHaveBeenCalled();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('denies an exhausted client before parsing or writing', async () => {
    mockAcquisitionIpLimit.mockResolvedValue(deniedRateLimit());

    const response = await POST(
      new NextRequest('http://localhost/api/acquisition', {
        method: 'POST',
        body: '{',
      })
    );

    expect(response.status).toBe(429);
    expect(mockAcquisitionIpLimit).toHaveBeenCalledWith('203.0.113.42');
    expect(mockAcquisitionGlobalLimit).not.toHaveBeenCalled();
    expect(mockGetCachedAuth).not.toHaveBeenCalled();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('denies an exhausted global budget before parsing or writing', async () => {
    mockAcquisitionGlobalLimit.mockResolvedValue(deniedRateLimit());

    const response = await POST(
      new NextRequest('http://localhost/api/acquisition', {
        method: 'POST',
        body: '{',
      })
    );

    expect(response.status).toBe(429);
    expect(mockAcquisitionIpLimit).toHaveBeenCalledWith('203.0.113.42');
    expect(mockAcquisitionGlobalLimit).toHaveBeenCalledWith('global');
    expect(mockGetCachedAuth).not.toHaveBeenCalled();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('fails closed before writing when durable limiting is unavailable', async () => {
    mockAcquisitionIpLimit.mockResolvedValue(deniedRateLimit(true));

    const response = await POST(request());

    expect(response.status).toBe(503);
    expect(mockAcquisitionGlobalLimit).not.toHaveBeenCalled();
    expect(mockGetCachedAuth).not.toHaveBeenCalled();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('rejects declared oversized bodies before JSON parsing or writing', async () => {
    const response = await POST(
      new NextRequest('http://localhost/api/acquisition', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(ACQUISITION_MAX_BODY_BYTES + 1),
        },
        body: '{}',
      })
    );

    expect(response.status).toBe(413);
    expect(mockAcquisitionIpLimit).toHaveBeenCalled();
    expect(mockAcquisitionGlobalLimit).toHaveBeenCalled();
    expect(mockGetCachedAuth).not.toHaveBeenCalled();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('rejects streamed bytes beyond a spoofed content length', async () => {
    const response = await POST(
      new NextRequest('http://localhost/api/acquisition', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': '1',
        },
        body: JSON.stringify({
          padding: 'x'.repeat(ACQUISITION_MAX_BODY_BYTES),
        }),
      })
    );

    expect(response.status).toBe(413);
    expect(mockGetCachedAuth).not.toHaveBeenCalled();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('records and links only the exact acquisition id for an authenticated user', async () => {
    mockGetCachedAuth.mockResolvedValue({
      userId: '0f8b2c1e-5d3a-4f6b-9a7c-1e2d3c4b5a69',
    });
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      recorded: true,
      linked: true,
    });
    // upsert, link, then pixel events: separate statements (a single
    // data-modifying CTE statement never linked a journey; see
    // tests/unit/lib/acquisition/journey-link.test.ts).
    expect(mockExecute).toHaveBeenCalledTimes(3);
    const sqlText = JSON.stringify(mockExecute.mock.calls.map(c => c[0]));
    expect(sqlText).toContain('pe.acquisition_id = journey.id');
    expect(sqlText).toContain('pe.user_id IS NULL');
    // Defect guard: getCachedAuth().userId is users.id, so the lookup must key
    // on users.id. Keying on better_auth_user_id never matched, and the
    // funnel's sign-in stage read 0 for every journey.
    expect(sqlText).toContain('WHERE id = ');
    expect(sqlText).not.toContain('better_auth_user_id =');
    expect(sqlText).toContain('0f8b2c1e-5d3a-4f6b-9a7c-1e2d3c4b5a69');
  });

  it('collapses a repeated capture of the same journey and path into one write', async () => {
    mockClaimTrafficWrite.mockResolvedValue('duplicate');
    mockGetCachedAuth.mockResolvedValue({ userId: null });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      recorded: true,
      linked: false,
      acquisitionId: '7f5bb735-8e88-4d78-ae32-5228cc12a8bb',
    });
    expect(mockClaimTrafficWrite).toHaveBeenCalledWith([
      'acquisition',
      '7f5bb735-8e88-4d78-ae32-5228cc12a8bb',
      '',
      'anonymous',
    ]);
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('keys the dedupe on the user so the sign-in link is never swallowed', async () => {
    mockGetCachedAuth.mockResolvedValue({
      userId: '0f8b2c1e-5d3a-4f6b-9a7c-1e2d3c4b5a69',
    });

    await POST(request());

    expect(mockClaimTrafficWrite).toHaveBeenCalledWith([
      'acquisition',
      '7f5bb735-8e88-4d78-ae32-5228cc12a8bb',
      '',
      '0f8b2c1e-5d3a-4f6b-9a7c-1e2d3c4b5a69',
    ]);
    expect(mockExecute).toHaveBeenCalled();
  });

  it('keeps writing when the dedupe store is unavailable', async () => {
    mockClaimTrafficWrite.mockResolvedValue('unavailable');
    mockGetCachedAuth.mockResolvedValue({ userId: null });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ recorded: true });
    expect(mockExecute).toHaveBeenCalledTimes(1);
  });

  it('uses a constant actor id, never the request-supplied journey id', async () => {
    mockGetCachedAuth.mockResolvedValue({ userId: null });
    await POST(request());
    expect(mockAtomic).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: 'system:acquisition-capture' })
    );
    mockAtomic.mockClear();
    mockGetCachedAuth.mockResolvedValue({
      userId: '0f8b2c1e-5d3a-4f6b-9a7c-1e2d3c4b5a69',
    });
    await POST(request());
    expect(mockAtomic).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: 'system:acquisition-capture' })
    );
  });

  it('captures under read committed so parallel tabs on one journey do not 500', async () => {
    // Under serializable, two tabs posting the same acquisition id at once
    // fail with "could not serialize access due to concurrent update"
    // (40001): the signed-in product crawl got 36 such 500s in one run.
    // Each statement here is a single-row upsert or a guarded UPDATE, and
    // the partial unique index on user_id still stops a double link.
    mockGetCachedAuth.mockResolvedValue({ userId: null });
    await POST(request());
    expect(mockAtomic).toHaveBeenCalledWith(
      expect.objectContaining({ isolationLevel: 'read committed' })
    );
  });

  it('reports linked false when the link guard refused the journey', async () => {
    mockGetCachedAuth.mockResolvedValue({
      userId: '0f8b2c1e-5d3a-4f6b-9a7c-1e2d3c4b5a69',
    });
    mockExecute.mockResolvedValue({ rows: [] });
    const response = await POST(request());
    expect(await response.json()).toMatchObject({
      recorded: true,
      linked: false,
    });
  });

  it('does not claim a link for a non-uuid auth id', async () => {
    mockGetCachedAuth.mockResolvedValue({ userId: 'ba-user-1' });
    const response = await POST(request());
    expect(await response.json()).toMatchObject({ linked: false });
    expect(JSON.stringify(mockExecute.mock.calls[0][0])).not.toContain(
      'ba-user-1'
    );
  });

  it.each([
    '/drop/Zx9PrivateCode42',
    '/p/Zx9PrivateCode42',
    '/v/Zx9PrivateCode42',
    '/l/Zx9PrivateCode42',
    '/l/Zx9PrivateCode42/claim',
    '/claim/Zx9PrivateCode42',
    '/claim/agent/Zx9PrivateCode42',
    '/content-preview/v1?token=Zx9PrivateCode42',
    '/waitlist/invite?token=Zx9PrivateCode42',
    '/investor-portal/respond?t=Zx9PrivateCode42',
    '/artist/claim?token=Zx9PrivateCode42',
    '/signin?redirect_url=%2Fdrop%2FZx9PrivateCode42',
  ])('never stores the private code an old tab sends: %s', async path => {
    mockGetCachedAuth.mockResolvedValue({ userId: null });
    const response = await POST(
      new NextRequest('http://localhost/api/acquisition', {
        method: 'POST',
        body: JSON.stringify({
          acquisitionId: '7f5bb735-8e88-4d78-ae32-5228cc12a8bb',
          capturedAt: '2026-09-20T00:00:00.000Z',
          currentPath: path,
          firstTouch: {
            source: 'instagram',
            landingPath: path,
            referrer: `https://jov.ie${path}`,
          },
        }),
      })
    );
    expect(response.status).toBe(200);
    const stored = JSON.stringify(mockExecute.mock.calls);
    expect(stored).not.toContain('Zx9PrivateCode42');
    expect(stored).toContain('instagram');
    expect(stored).toContain('https://jov.ie/');
    expect(stored).toContain('landingPath');
  });

  it('rejects malformed ids without writing', async () => {
    mockGetCachedAuth.mockResolvedValue({ userId: null });
    expect((await POST(request('not-an-id'))).status).toBe(400);
    expect(mockExecute).not.toHaveBeenCalled();
  });
});

const browserId = '7f5bb735-8e88-4d78-ae32-5228cc12a8bb';
async function signedRequest(body: Record<string, unknown>) {
  const discovery = await buildAgentHandoffDiscovery(supportedAgentDecision());
  const token = new URL(discovery.handoffUrl as string).searchParams.get(
    AGENT_INTENT_QUERY
  ) as string;
  const envelope = await openFirstTouchEnvelope(token);
  return {
    envelope,
    request: new NextRequest('https://jov.ie/api/acquisition', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `jovie_first_touch=${token}`,
      },
      body: JSON.stringify(body),
    }),
  };
}

describe('signed acquisition capture', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    resetRateLimitMocks();
    mockGetCachedAuth.mockResolvedValue({
      userId: '0f8b2c1e-5d3a-4f6b-9a7c-1e2d3c4b5a69',
    });
    mockExecute.mockReset();
    mockExecute.mockResolvedValue({ rows: [{ id: 'journey' }] });
    vi.stubEnv('ACQUISITION_FIRST_TOUCH_SECRET', 'capture-test-signing-key');
  });
  it('persists signed source and identity instead of unsigned browser values', async () => {
    const { envelope, request: req } = await signedRequest({
      acquisitionId: browserId,
      capturedAt: new Date().toISOString(),
      firstTouch: { source: 'forged' },
    });
    expect(await (await POST(req)).json()).toMatchObject({
      acquisitionId: envelope?.id,
      recorded: true,
      linked: true,
    });
    const persisted = JSON.stringify(mockExecute.mock.calls[0][0]);
    expect(persisted).toContain(envelope?.id);
    expect(persisted).toContain('agent-handoff');
    expect(persisted).not.toContain('forged');
    expect(persisted).not.toContain(browserId);
  });
  it('rejects attempts to submit agent evidence through unsigned request bodies', async () => {
    const { request: req } = await signedRequest({
      acquisitionId: browserId,
      capturedAt: new Date().toISOString(),
      firstTouch: { agentIntent: { rail: 'ordinary-web-checkout' } },
    });
    expect((await POST(req)).status).toBe(400);
    expect(mockExecute).not.toHaveBeenCalled();
  });
  it('revokes the same signed identity even before client storage has synchronized', async () => {
    const { envelope, request: req } = await signedRequest({
      action: 'revoke',
      acquisitionId: browserId,
    });
    expect((await POST(req)).status).toBe(200);
    const persisted = JSON.stringify(mockExecute.mock.calls[0][0]);
    expect(persisted).toContain(envelope?.id);
    expect(persisted).not.toContain(browserId);
  });
});
