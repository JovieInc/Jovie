import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { caseChecks } from '../../../../../../../scripts/lib/__tests__/fixtures/prod-cert-fakes.mjs';

const { verifyCronRequestMock, recordMock, readMock } = vi.hoisted(() => ({
  verifyCronRequestMock: vi.fn(),
  recordMock: vi.fn(),
  readMock: vi.fn(),
}));

vi.mock('@/lib/cron/auth', () => ({
  verifyCronRequest: verifyCronRequestMock,
}));
vi.mock('@/lib/ovie/mcp/postgres-backend', () => ({
  postgresRecordBackend: () => ({}),
}));
vi.mock(
  '@/lib/ovie/certifications/prod-golden-path-ledger',
  async importOriginal => ({
    ...(await importOriginal<
      typeof import('@/lib/ovie/certifications/prod-golden-path-ledger')
    >()),
    recordProdGoldenPathRun: recordMock,
    readProdGoldenPathLedger: readMock,
  })
);
vi.mock('@/lib/utils/logger', () => ({ logger: { error: vi.fn() } }));

import { ProdGoldenPathPersistenceError } from '@/lib/ovie/certifications/prod-golden-path-ledger';
import { GET, POST } from './route';

const SHA = 'b'.repeat(40);
const T0 = '2026-10-28T20:00:00.000Z';
const T1 = '2026-10-28T20:00:05.000Z';

function receipt(overrides: Record<string, unknown> = {}) {
  return {
    schema: 'jovie.prod-golden-path-receipt/v1',
    surface: 'landing',
    status: 'passed',
    sha: SHA,
    deploymentId: 'dpl_1',
    startedAt: T0,
    endedAt: T1,
    runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1',
    screenIds: ['web.homepage'],
    identity: 'anonymous',
    checks: caseChecks(
      String(overrides.surface ?? 'landing'),
      String(overrides.sha ?? SHA)
    ),
    blocker: null,
    issueUrl: null,
    observations: [],
    ...overrides,
  };
}

function post(payload: unknown) {
  return POST(
    new Request('https://jov.ie/api/internal/ovie/golden-path-evidence', {
      method: 'POST',
      headers: { authorization: 'Bearer secret' },
      body: JSON.stringify(payload),
    })
  );
}

describe('POST /api/internal/ovie/golden-path-evidence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    verifyCronRequestMock.mockReturnValue(null);
    recordMock.mockResolvedValue({ recorded: ['landing'], stale: [] });
    readMock.mockResolvedValue(null);
  });

  it('rejects unauthenticated callers before touching the store', async () => {
    verifyCronRequestMock.mockReturnValue(
      NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    );
    expect((await post({ receipts: [receipt()] })).status).toBe(401);
    expect(recordMock).not.toHaveBeenCalled();
  });

  it('accepts one staging outcome without updating production surfaces', async () => {
    const stagingWalk = { run: '10:1', sha: SHA, state: 'passed' };
    expect((await post({ stagingWalk })).status).toBe(200);
    expect(recordMock).toHaveBeenCalledWith(
      expect.objectContaining({ receipts: [], stagingWalk })
    );
    expect((await post({ stagingWalk, receipts: [receipt()] })).status).toBe(
      400
    );
    expect(
      (await post({ stagingWalk: { ...stagingWalk, state: 'bypass' } })).status
    ).toBe(400);
    expect(recordMock).toHaveBeenCalledTimes(1);
  });

  it('records a valid run', async () => {
    const response = await post({ receipts: [receipt()] });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      recorded: ['landing'],
      stale: [],
      qualityScoreboard: { status: 'skipped', reason: 'ledger_missing' },
    });
  });

  it.each([
    ['an unknown surface', { receipts: [receipt({ surface: 'billing' })] }],
    ['a short sha', { receipts: [receipt({ sha: 'abc' })] }],
    ['no receipts', { receipts: [] }],
    ['unknown fields', { receipts: [receipt()], founderDecision: 'approved' }],
  ])('rejects %s', async (_label, payload) => {
    expect((await post(payload)).status).toBe(400);
    expect(recordMock).not.toHaveBeenCalled();
  });

  it('accepts a carried receipt naming the run it came from (JOV-14402)', async () => {
    recordMock.mockResolvedValue({ recorded: ['landing'], stale: [] });
    const carriedFrom = {
      sha: 'a'.repeat(40),
      endedAt: T0,
      runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1',
    };
    const response = await post({ receipts: [receipt({ carriedFrom })] });
    expect(response.status).toBe(200);
    expect(recordMock.mock.calls[0][0].receipts[0].carriedFrom).toEqual(
      carriedFrom
    );
    const bad = await post({
      receipts: [receipt({ carriedFrom: { ...carriedFrom, extra: 1 } })],
    });
    expect(bad.status).toBe(400);
  });

  it('maps a persistence rejection to 422', async () => {
    recordMock.mockRejectedValue(new ProdGoldenPathPersistenceError('bad'));
    expect((await post({ receipts: [receipt()] })).status).toBe(422);
  });
  it('records a receipt carrying per-surface browser evidence (JOV-9625)', async () => {
    const response = await post({
      receipts: [
        receipt({
          consoleErrorCount: 0,
          networkErrorCount: 2,
          screenshot: {
            format: 'jpeg',
            dataUrl: 'data:image/jpeg;base64,frame',
          },
        }),
      ],
    });
    expect(response.status).toBe(200);
    expect(recordMock).toHaveBeenCalledTimes(1);
    const stored = recordMock.mock.calls[0][0].receipts[0];
    expect(stored.consoleErrorCount).toBe(0);
    expect(stored.networkErrorCount).toBe(2);
    expect(stored.screenshot.dataUrl).toBe('data:image/jpeg;base64,frame');
  });

  it('records the admin inventory readback as receipt evidence (JOV-9625)', async () => {
    const response = await post({
      receipts: [
        receipt({
          adminInventoryReadback: {
            status: 'blocked',
            detail:
              'GET /api/ovie/certifications returned HTTP 403 for browse-admin+clerk_test@jov.ie — the fixture is not an admin in production',
          },
        }),
      ],
    });
    expect(response.status).toBe(200);
    const stored = recordMock.mock.calls[0][0].receipts[0];
    expect(stored.adminInventoryReadback.status).toBe('blocked');
  });

  it('rejects a malformed screenshot payload (JOV-9625)', async () => {
    const response = await post({
      receipts: [
        receipt({
          screenshot: {
            format: 'png',
            dataUrl: 'data:image/png;base64,frame',
          },
        }),
      ],
    });
    expect(response.status).toBe(400);
    expect(recordMock).not.toHaveBeenCalled();
  });
});

describe('GET /api/internal/ovie/golden-path-evidence (certified surfaces)', () => {
  const get = () =>
    GET(
      new Request('https://jov.ie/api/internal/ovie/golden-path-evidence', {
        headers: { authorization: 'Bearer secret' },
      })
    );

  beforeEach(() => {
    vi.clearAllMocks();
    verifyCronRequestMock.mockReturnValue(null);
  });

  it('requires the cron secret', async () => {
    verifyCronRequestMock.mockReturnValue(
      NextResponse.json({ error: 'unauthorized' }, { status: 401 })
    );
    const response = await get();
    expect(response.status).toBe(401);
    expect(readMock).not.toHaveBeenCalled();
  });

  it('reports a missing ledger as certifying nothing', async () => {
    readMock.mockResolvedValue(null);
    const body = await (await get()).json();
    expect(body).toMatchObject({
      schema: 'jovie.prod-golden-path-certified/v1',
      ledger: 'missing',
      qualification: {
        staging: 0,
        production: 0,
        required: 3,
        certified: false,
      },
      certifiedSurfaces: [],
    });
  });

  it('lists surfaces whose latest production receipt passed recently', async () => {
    const now = new Date().toISOString();
    readMock.mockResolvedValue({
      schemaVersion: 1,
      contract: 'jovie.prod-golden-path-ledger/v1',
      updatedAt: now,
      surfaces: {
        'public-profile': {
          latest: receipt({
            surface: 'public-profile',
            startedAt: now,
            endedAt: now,
          }),
          lastPassedSha: SHA,
          history: [],
        },
        landing: {
          latest: receipt({ status: 'failed', startedAt: now, endedAt: now }),
          lastPassedSha: null,
          history: [],
        },
      },
    });
    const response = await get();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.ledger).toBe('present');
    expect(body.certifiedSurfaces).toEqual(['public-profile']);
    expect(body).not.toHaveProperty('maxAgeMs');
  });

  it('returns the served SHA and each surface certified SHA for carry decisions (JOV-14402)', async () => {
    const OLD = 'a'.repeat(40);
    readMock.mockResolvedValue({
      schemaVersion: 1,
      contract: 'jovie.prod-golden-path-ledger/v1',
      updatedAt: T1,
      surfaces: {
        landing: {
          latest: receipt(),
          lastPassedSha: SHA,
          lastPassed: {
            sha: SHA,
            endedAt: T1,
            runUrl: null,
            carriedFrom: null,
            checks: receipt().checks,
            deploymentId: 'dpl_1',
          },
          history: [],
        },
        chat: {
          latest: receipt({
            surface: 'chat',
            sha: OLD,
            startedAt: '2026-10-27T20:00:00.000Z',
            endedAt: '2026-10-27T20:00:05.000Z',
          }),
          lastPassedSha: OLD,
          history: [],
        },
      },
    });
    const body = await (await get()).json();
    expect(body.servedSha).toBe(SHA);
    expect(body.certifiedSurfaces).toEqual(['landing']);
    expect(body.surfaces.landing).toMatchObject({
      certifiedSha: SHA,
      certified: true,
    });
    expect(body.surfaces.chat).toMatchObject({
      certifiedSha: OLD,
      certified: false,
      lastPassed: { sha: OLD, endedAt: '2026-10-27T20:00:05.000Z' },
    });
    expect(body.surfaces.checkout).toEqual({
      certifiedSha: null,
      certified: false,
      lastPassed: null,
      latest: null,
    });
  });

  it('answers 503 when the ledger cannot be read', async () => {
    readMock.mockRejectedValue(new Error('db down'));
    expect((await get()).status).toBe(503);
  });
});
