import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryCertificationBackend } from '@/lib/ovie/certifications/fixtures';
import {
  PROD_GOLDEN_PATH_RECEIPT_SCHEMA,
  PROD_GOLDEN_PATH_SURFACE_IDS,
  type ProdGoldenPathReceipt,
} from '@/lib/ovie/certifications/prod-golden-path-ledger';
import {
  projectQualityScoreboard,
  QUALITY_SCOREBOARD_CONTRACT,
} from '@/lib/ovie/certifications/quality-scoreboard';
import { readQualityScoreboardLedger } from '@/lib/ovie/certifications/quality-scoreboard-ledger';
import {
  caseChecks,
  SHA,
  T,
} from '../../../../../../../scripts/lib/__tests__/fixtures/prod-cert-fakes.mjs';
import { POST } from './route';

const records = new Map<string, unknown>();
const backend = memoryCertificationBackend(records);

vi.mock('@/lib/cron/auth', () => ({
  verifyCronRequest: vi.fn(() => null),
}));
vi.mock('@/lib/ovie/mcp/postgres-backend', () => ({
  postgresRecordBackend: () => backend,
}));

function surfaceReceipt(surface: string): ProdGoldenPathReceipt {
  return {
    schema: PROD_GOLDEN_PATH_RECEIPT_SCHEMA,
    surface: surface as ProdGoldenPathReceipt['surface'],
    status: 'passed',
    sha: SHA,
    deploymentId: 'dpl_1',
    startedAt: '2026-10-28T20:00:00.000Z',
    endedAt: T,
    runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/7202',
    screenIds: ['web.homepage'],
    identity: 'anonymous',
    checks: caseChecks(surface, SHA),
    blocker: null,
    issueUrl: null,
    observations: [],
  };
}

function post(receipts: ProdGoldenPathReceipt[]) {
  return POST(
    new Request('https://jov.ie/api/internal/ovie/golden-path-evidence', {
      method: 'POST',
      headers: { authorization: 'Bearer secret' },
      body: JSON.stringify({ receipts }),
    })
  );
}

describe('POST golden-path-evidence -> Summer quality scoreboard producer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    records.clear();
  });

  it('does not connect the quality scoreboard until release certification is complete', async () => {
    const response = await post([surfaceReceipt('landing')]);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.qualityScoreboard).toEqual({
      status: 'skipped',
      reason: 'not_certified',
    });
    expect(await readQualityScoreboardLedger(backend)).toBeNull();
  });

  it('persists a scoreboard receipt after a complete golden-path post', async () => {
    const response = await post(
      PROD_GOLDEN_PATH_SURFACE_IDS.map(surfaceReceipt)
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.qualityScoreboard.status).toBe('recorded');

    const ledger = await readQualityScoreboardLedger(backend);
    const projection = projectQualityScoreboard({
      receipts: Object.values(ledger?.receipts ?? {}),
      generatedAt: T,
      windowStart: '2026-10-01T00:00:00.000Z',
    });
    expect(projection.contract).toBe(QUALITY_SCOREBOARD_CONTRACT);
    expect(projection.source).toEqual({ status: 'connected', receiptCount: 1 });
  });
});
